/**
 * Núcleo do provedor AnimeFire, compartilhado entre o servidor Node
 * (src/animefire.js) e o Cloudflare Worker (worker/worker.js).
 *
 * Aqui vive tudo que é plataforma-neutra: cliente da API, cache em memória,
 * normalização dos payloads, montagem do caminho do proxy e reescrita das
 * playlists HLS. Os invólucros cuidam só do transporte:
 *   - Node: `node:stream` + `res` do Express;
 *   - Worker: `Response`/`Headers` + roteador HTTP.
 *
 * API pública do AnimeFire (api.animefire.one):
 *   GET /home                                  home (hero + carrosséis)
 *   GET /animes?q=&genre=&audio=&page=         catálogo / filtro / busca
 *   GET /animes/pesquisar?q=&genre=&audio=&page= busca
 *   GET /anime/:id                             ficha (temporadas, episódios)
 *   GET /episode/:id                           streams HLS por faixa de áudio
 */

import { DECADE_CONFIG } from './decades.js';
import { DECADE_CARDS } from './decades-data.js';

export const DEFAULT_API = 'https://api.animefire.one';
export const DEFAULT_SITE = 'https://animefire.one';
export const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

export const TTL_MS = 10 * 60 * 1000;
export const MAX_CACHE_ENTRIES = 400;

export const SAFE_ID = /^[A-Za-z0-9_-]{1,48}$/;
export const SAFE_AUDIO = /^[a-z0-9_-]{1,24}$/i;

export function safeId(value) {
  return SAFE_ID.test(String(value || ''));
}

export function safeAudio(value) {
  return SAFE_AUDIO.test(String(value || ''));
}

function normalizeBase(value, fallback) {
  const clean = String(value || '').trim().replace(/\/+$/, '');
  return clean || fallback;
}

/* ---------- normalização ---------- */

export function titleOf(titles, fallback = '') {
  if (!titles || typeof titles !== 'object') return fallback;
  return titles.BR || titles.US || titles.JP || Object.values(titles)[0] || fallback;
}

export function yearOf(value) {
  if (!value) return null;
  const year = Number(String(value).slice(0, 4));
  return Number.isInteger(year) && year > 1900 ? year : null;
}

export function normalizeCard(card) {
  return {
    kind: 'anime',
    id: card.id,
    title: titleOf(card.titles, card.id),
    titles: card.titles || {},
    audio: card.audio || '',
    status: card.status || '',
    year: yearOf(card.published_at),
    cover: card.poster_src || '',
    coverSet: card.poster_srcset || '',
    lastEpisodeAt: card.last_episode_at || null,
    mostLiked: Boolean(card.most_liked),
    premieresAt: card.premieres_at || null,
    isNewSeason: Boolean(card.is_new_season),
    nextAir: card.next_air || null,
  };
}

export function normalizeHero(card) {
  return {
    ...normalizeCard(card),
    synopsis: card.synopsis || '',
    trailer: card.trailer || '',
    backdrop: card.backdrop_src || '',
    backdropSet: card.backdrop_srcset || '',
    firstEpisode: card.first_episode || null,
  };
}

export function normalizeRowItem(card) {
  // Item de "Novos episódios": id é o do episódio, não o do anime.
  if (card.created_at && card.season !== undefined && card.number !== undefined) {
    return {
      kind: 'episode',
      id: card.id,
      title: titleOf(card.titles, card.id),
      titles: card.titles || {},
      audio: card.audio || '',
      season: card.season ?? 1,
      number: card.number ?? 0,
      createdAt: card.created_at || '',
      cover: card.poster_src || '',
      coverSet: card.poster_srcset || '',
    };
  }
  return normalizeCard(card);
}

export function publicEpisode(ep) {
  if (!ep) return null;
  return {
    ...ep,
    streams: ep.streams.map((stream) => ({
      audio: stream.audio,
      offline: stream.offline,
      qualities: stream.qualities,
      src:
        stream.offline || !stream.upstream
          ? null
          : `/api/animefire/hls/${encodeURIComponent(ep.id)}/${encodeURIComponent(stream.audio)}`,
    })),
  };
}

/* ---------- proxy HLS: regras puras ---------- */

export function proxyRef(abs, base, tokenDir, episodeId, audio) {
  if (abs.origin === base.origin && abs.pathname.startsWith(tokenDir)) {
    return (
      `/api/animefire/hls/${encodeURIComponent(episodeId)}/${encodeURIComponent(audio)}` +
      `?u=${encodeURIComponent(abs.href)}`
    );
  }
  return abs.href;
}

export function rewritePlaylist(text, playlistUrl, base, tokenDir, episodeId, audio) {
  return String(text)
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return line;

      if (trimmed.startsWith('#')) {
        // #EXT-X-MAP:URI="..." e afins.
        return line.replace(/URI="([^"]+)"/g, (match, uri) => {
          try {
            return `URI="${proxyRef(new URL(uri, playlistUrl), base, tokenDir, episodeId, audio)}"`;
          } catch {
            return match;
          }
        });
      }

      try {
        return proxyRef(new URL(trimmed, playlistUrl), base, tokenDir, episodeId, audio);
      } catch {
        return line;
      }
    })
    .join('\n');
}

/**
 * Resolve o alvo do proxy: sem `u` é o master; com `u` só aceita https, mesmo
 * host e mesmo diretório do token do stream (não vira proxy aberto).
 */
export function resolveStreamTarget(upstream, u) {
  let base;
  try {
    base = new URL(upstream);
  } catch {
    return { ok: false, status: 502, error: 'stream inválido' };
  }
  const tokenDir = new URL('.', base).pathname;

  if (!u) return { ok: true, base, tokenDir, target: base };

  let target;
  try {
    target = new URL(String(u));
  } catch {
    return { ok: false, status: 400, error: 'parâmetro u inválido' };
  }
  if (
    target.protocol !== 'https:' ||
    target.origin !== base.origin ||
    !target.pathname.startsWith(tokenDir)
  ) {
    return { ok: false, status: 403, error: 'fora do diretório do stream' };
  }
  return { ok: true, base, tokenDir, target };
}

export function isPlaylistTarget(target, contentType) {
  const type = String(contentType || '').toLowerCase();
  return type.includes('mpegurl') || /\.m3u8$/i.test(target.pathname);
}

export function upstreamRequestHeaders({ site, userAgent, range }) {
  const headers = {
    'User-Agent': userAgent,
    Accept: '*/*',
    Referer: `${site}/`,
    Origin: site,
  };
  if (range) headers.Range = range;
  return headers;
}

/* ---------- cliente ---------- */

/**
 * Cria uma instância do provedor com o próprio cache e configuração.
 * `fetchImpl` existe para testes; em produção usa o `fetch` global.
 */
export function createAnimefire({
  api = DEFAULT_API,
  site = DEFAULT_SITE,
  userAgent = USER_AGENT,
  ttl = TTL_MS,
  maxEntries = MAX_CACHE_ENTRIES,
  retryDelay = 250,
  fetchImpl,
} = {}) {
  const API = normalizeBase(api, DEFAULT_API);
  const SITE = normalizeBase(site, DEFAULT_SITE);
  const doFetch = fetchImpl || ((...args) => fetch(...args));
  const cache = new Map();

  function cached(key) {
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < ttl) return hit.value;
    cache.delete(key);
    return null;
  }

  function remember(key, value) {
    cache.set(key, { at: Date.now(), value });
    if (cache.size > maxEntries) cache.delete(cache.keys().next().value);
    return value;
  }

  async function getJson(pathname) {
    const url = `${API}${pathname}`;
    let lastErr;

    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const res = await doFetch(url, {
          headers: {
            'User-Agent': userAgent,
            Accept: 'application/json',
            Origin: SITE,
            Referer: `${SITE}/`,
          },
          signal: AbortSignal.timeout(15_000),
        });
        if (res.status === 404) return null;
        if (!res.ok) throw new Error(`animefire respondeu HTTP ${res.status}`);
        return await res.json();
      } catch (err) {
        lastErr = err;
        if (attempt < 2 && retryDelay > 0) {
          await new Promise((resolve) => setTimeout(resolve, retryDelay * 2 ** attempt));
        }
      }
    }

    throw lastErr;
  }

  /** Home: hero + carrosséis (novos episódios, tops, tags) + lista de gêneros. */
  async function home() {
    const key = 'home';
    const hit = cached(key);
    if (hit) return hit;

    const [json, list, filmes] = await Promise.all([
      getJson('/home?v=3'),
      getJson('/animes?page=1&v=3').catch(() => null),
      getJson('/animes/filmes?page=1&v=3').catch(() => null),
    ]);
    const data = json?.data;
    if (!data) throw new Error('resposta vazia de /home');

    const hero = (data.hero?.items || []).map(normalizeHero);
    const apiRows = (data.carousels || [])
      .map((carousel) => ({
        key: carousel.key || '',
        title: carousel.title || '',
        sub: carousel.sub || '',
        items: (carousel.items || []).map(normalizeRowItem),
      }))
      .filter((row) => row.items.length);

    // Fileiras por década: dataset estático (a API não filtra por ano).
    const decadeRows = DECADE_CONFIG
      .map((config) => ({
        key: config.key,
        title: config.title,
        sub: config.sub,
        items: (DECADE_CARDS[config.key] || []).map(normalizeCard),
      }))
      .filter((row) => row.items.length);

    const filmesRow = {
      key: 'filmes',
      title: 'Filmes',
      sub: 'longas de anime',
      items: (filmes?.data || []).map(normalizeCard),
    };

    const rows = [...apiRows, ...decadeRows, filmesRow].filter((row) => row.items.length);

    return remember(key, { hero, rows, genres: list?.meta?.genres || [] });
  }

  /** Catálogo / busca: `q` procura por título; `genre` e `audio` filtram. */
  async function browse({ q = '', genre = '', audio = '', page = 1 } = {}) {
    const query = String(q || '').trim();
    const wantedGenre = String(genre || '').trim();
    const wantedAudio = String(audio || '').trim();
    const pageNum = Math.max(1, Number(page) || 1);
    const key = `browse|${pageNum}|${wantedGenre}|${wantedAudio}|${query}`;
    const hit = cached(key);
    if (hit) return hit;

    const params = new URLSearchParams();
    params.set('page', String(pageNum));
    params.set('v', '3');
    if (query) params.set('q', query);
    if (wantedGenre) params.set('genre', wantedGenre);
    if (wantedAudio) params.set('audio', wantedAudio);

    const pathname = query ? '/animes/pesquisar' : '/animes';
    const json = await getJson(`${pathname}?${params}`);
    if (!json) {
      return remember(key, {
        query, genre: wantedGenre, audio: wantedAudio,
        page: pageNum, pages: 0, total: 0, genres: [], results: [],
      });
    }

    const results = (json.data || []).map(normalizeCard);
    return remember(key, {
      query,
      genre: wantedGenre,
      audio: wantedAudio,
      page: Number(json.meta?.current_page) || pageNum,
      pages: Number(json.meta?.last_page) || 1,
      total: Number(json.meta?.total) || results.length,
      genres: json.meta?.genres || [],
      results,
    });
  }

  /** Ficha do anime: temporadas e episódios. */
  async function anime(id) {
    const key = `anime|${id}`;
    const hit = cached(key);
    if (hit) return hit;

    const json = await getJson(`/anime/${encodeURIComponent(id)}?v=3`);
    const data = json?.data;
    if (!data) return null;

    const hero = data.hero || {};
    const out = {
      id: hero.id || id,
      title: titleOf(hero.titles, id),
      titles: hero.titles || {},
      synopsis: hero.synopsis || '',
      audio: hero.audio || '',
      status: hero.status || '',
      score: typeof hero.score === 'number' ? hero.score : null,
      ageRating: hero.age_rating || '',
      genres: Array.isArray(hero.genres) ? hero.genres : [],
      year: yearOf(hero.published_at),
      publishedAt: hero.published_at || null,
      cover: hero.poster_src || '',
      backdrop: hero.backdrop_src || '',
      trailer: hero.trailer || '',
      seasons: (data.seasons || []).map((season) => ({
        number: season.number,
        title: season.title || '',
        firstEpisode: season.first_episode_number ?? null,
      })),
      episodes: (data.episodes || []).map((ep) => ({
        id: ep.id,
        season: ep.season ?? 1,
        number: ep.number,
        title: ep.title || '',
        audio: ep.audio || '',
        still: ep.still_src || '',
        synopsis: ep.synopsis || '',
        createdAt: ep.created_at || null,
      })),
    };

    return remember(key, out);
  }

  /** Episódio: streams por faixa de áudio (inclui a URL original do CDN). */
  async function episode(id) {
    const key = `episode|${id}`;
    const hit = cached(key);
    if (hit) return hit;

    const json = await getJson(`/episode/${encodeURIComponent(id)}?v=3`);
    const data = json?.data;
    if (!data) return null;

    const out = {
      id: data.id || id,
      title: data.title || '',
      anime: data.anime
        ? {
            id: data.anime.id,
            title: titleOf(data.anime.titles, data.anime.id),
            cover: data.anime.poster_src || '',
          }
        : null,
      season: data.season ?? null,
      number: data.number ?? null,
      audio: data.audio || '',
      streams: (data.streams || []).map((stream) => ({
        audio: stream.audio || '',
        offline: Boolean(stream.is_offline) || !stream.url,
        mtl: Boolean(stream.is_mtl),
        qualities: Array.isArray(stream.qualities) ? stream.qualities : [],
        upstream: stream.url || '',
      })),
      nextEpisode: data.nextEpisode
        ? {
            id: data.nextEpisode.id,
            season: data.nextEpisode.season,
            number: data.nextEpisode.number,
            title: data.nextEpisode.title || '',
            audio: data.nextEpisode.audio || '',
          }
        : null,
    };

    return remember(key, out);
  }

  function clearCache() {
    cache.clear();
  }

  return {
    api: API,
    site: SITE,
    userAgent,
    safeId,
    safeAudio,
    home,
    browse,
    anime,
    episode,
    publicEpisode,
    clearCache,
  };
}
