import { Readable } from 'node:stream';

/**
 * AnimeFire (animefire.one) — único provedor do app.
 *
 * Catálogo, capas, temporadas, episódios e streams vêm da API pública do site
 * (api.animefire.one):
 *   GET /home                       home (hero + carrosséis)
 *   GET /animes?q=&genre=&audio=&page=      catálogo / filtro / busca
 *   GET /animes/pesquisar?q=&genre=&audio=&page=  busca
 *   GET /anime/:id                  ficha (temporadas, episódios, gêneros)
 *   GET /episode/:id                streams HLS por faixa de áudio
 *
 * O vídeo mora em CDN de terceiros (ex.: akumast.net) com CORS restrito à
 * origem do site original, então o player toca pelo proxy `/api/animefire/hls`:
 * o servidor busca a playlist/segmento com os cabeçalhos do site original e
 * reescreve as URIs para continuarem dentro do próprio proxy.
 */

const API = (process.env.ANIMEFIRE_API || 'https://api.animefire.one').replace(/\/+$/, '');
const SITE = (process.env.ANIMEFIRE_SITE || 'https://animefire.one').replace(/\/+$/, '');
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

const TTL = 10 * 60 * 1000;
const cache = new Map();

const SAFE_ID = /^[A-Za-z0-9_-]{1,48}$/;
const SAFE_AUDIO = /^[a-z0-9_-]{1,24}$/i;

export function safeId(value) {
  return SAFE_ID.test(String(value || ''));
}

export function safeAudio(value) {
  return SAFE_AUDIO.test(String(value || ''));
}

function cached(key) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.value;
  cache.delete(key);
  return null;
}

function remember(key, value) {
  cache.set(key, { at: Date.now(), value });
  if (cache.size > 400) cache.delete(cache.keys().next().value);
  return value;
}

async function getJson(pathname) {
  const url = `${API}${pathname}`;
  let lastErr;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': UA, Accept: 'application/json', Origin: SITE },
        signal: AbortSignal.timeout(15_000),
      });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`animefire respondeu HTTP ${res.status}`);
      return await res.json();
    } catch (err) {
      lastErr = err;
      await new Promise((resolve) => setTimeout(resolve, 250 * 2 ** attempt));
    }
  }

  throw lastErr;
}

function titleOf(titles, fallback = '') {
  if (!titles || typeof titles !== 'object') return fallback;
  return titles.BR || titles.US || titles.JP || Object.values(titles)[0] || fallback;
}

function yearOf(value) {
  if (!value) return null;
  const year = Number(String(value).slice(0, 4));
  return Number.isInteger(year) && year > 1900 ? year : null;
}

function normalizeCard(card) {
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

function normalizeHero(card) {
  return {
    ...normalizeCard(card),
    synopsis: card.synopsis || '',
    trailer: card.trailer || '',
    backdrop: card.backdrop_src || '',
    backdropSet: card.backdrop_srcset || '',
    firstEpisode: card.first_episode || null,
  };
}

function normalizeRowItem(card) {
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

/** Home: hero + carrosséis (novos episódios, tops, tags) + lista de gêneros. */
export async function home() {
  const key = 'home';
  const hit = cached(key);
  if (hit) return hit;

  const [json, list] = await Promise.all([
    getJson('/home?v=3'),
    getJson('/animes?page=1&v=3').catch(() => null),
  ]);
  const data = json?.data;
  if (!data) throw new Error('resposta vazia de /home');

  const hero = (data.hero?.items || []).map(normalizeHero);
  const rows = (data.carousels || [])
    .map((carousel) => ({
      key: carousel.key || '',
      title: carousel.title || '',
      sub: carousel.sub || '',
      items: (carousel.items || []).map(normalizeRowItem),
    }))
    .filter((row) => row.items.length);

  return remember(key, { hero, rows, genres: list?.meta?.genres || [] });
}

/** Catálogo / busca: `q` procura por título; `genre` e `audio` filtram. */
export async function browse({ q = '', genre = '', audio = '', page = 1 } = {}) {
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
export async function anime(id) {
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
export async function episode(id) {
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

/** Versão para o navegador: troca a URL do CDN pelo caminho do proxy. */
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

function proxyRef(abs, base, tokenDir, episodeId, audio) {
  if (abs.origin === base.origin && abs.pathname.startsWith(tokenDir)) {
    return (
      `/api/animefire/hls/${encodeURIComponent(episodeId)}/${encodeURIComponent(audio)}` +
      `?u=${encodeURIComponent(abs.href)}`
    );
  }
  return abs.href;
}

function rewritePlaylist(text, playlistUrl, base, tokenDir, episodeId, audio) {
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
 * Proxy do HLS. Sem `?u=` entrega o master do episódio; com `?u=` entrega a
 * variante/segmento, desde que continue no mesmo host e no mesmo diretório do
 * token do stream (não vira proxy aberto).
 */
export async function proxyStream(req, res, episodeId, audio) {
  if (!safeId(episodeId) || !safeAudio(audio)) {
    return res.status(400).json({ error: 'parâmetros inválidos' });
  }

  let ep;
  try {
    ep = await episode(episodeId);
  } catch (err) {
    return res.status(502).json({ error: err.message });
  }
  if (!ep) return res.status(404).json({ error: 'episódio não encontrado' });

  const stream = ep.streams.find((item) => item.audio === audio);
  if (!stream || stream.offline || !stream.upstream) {
    return res.status(404).json({ error: 'faixa indisponível' });
  }

  let base;
  try {
    base = new URL(stream.upstream);
  } catch {
    return res.status(502).json({ error: 'stream inválido' });
  }
  const tokenDir = new URL('.', base).pathname;

  let target = base;
  if (req.query.u) {
    try {
      target = new URL(String(req.query.u));
    } catch {
      return res.status(400).json({ error: 'parâmetro u inválido' });
    }
    if (
      target.protocol !== 'https:' ||
      target.origin !== base.origin ||
      !target.pathname.startsWith(tokenDir)
    ) {
      return res.status(403).json({ error: 'fora do diretório do stream' });
    }
  }

  const headers = {
    'User-Agent': UA,
    Accept: '*/*',
    Referer: `${SITE}/`,
    Origin: SITE,
  };
  if (req.headers.range) headers.Range = req.headers.range;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20_000);
  res.on('close', () => controller.abort());

  let upstream;
  try {
    upstream = await fetch(target, { headers, redirect: 'follow', signal: controller.signal });
  } catch (err) {
    clearTimeout(timer);
    return res.status(502).json({ error: `cdn: ${err.message}` });
  }
  clearTimeout(timer);

  if (!upstream.ok) {
    return res.status(upstream.status === 404 ? 404 : 502).json({
      error: `cdn respondeu HTTP ${upstream.status}`,
    });
  }

  const type = String(upstream.headers.get('content-type') || '').toLowerCase();
  const isPlaylist = type.includes('mpegurl') || /\.m3u8$/i.test(target.pathname);

  if (isPlaylist) {
    const text = await upstream.text();
    const out = rewritePlaylist(text, target, base, tokenDir, episodeId, audio);
    res.set('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
    res.set('Cache-Control', 'no-store');
    return res.status(200).send(out);
  }

  res.status(upstream.status);
  res.set('Content-Type', upstream.headers.get('content-type') || 'application/octet-stream');
  res.set('Cache-Control', 'no-store');
  const length = upstream.headers.get('content-length');
  if (length) res.set('Content-Length', length);
  const contentRange = upstream.headers.get('content-range');
  if (contentRange) res.set('Content-Range', contentRange);
  const acceptRanges = upstream.headers.get('accept-ranges');
  if (acceptRanges) res.set('Accept-Ranges', acceptRanges);

  if (!upstream.body) return res.end();
  const body = Readable.fromWeb(upstream.body);
  body.on('error', () => res.destroy());
  body.pipe(res);
}
