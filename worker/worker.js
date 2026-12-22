/**
 * anime-desk-proxy — Cloudflare Worker que serve de backend para o site
 * estático do anime-desk no GitHub Pages.
 *
 * O GitHub Pages só entrega arquivos estáticos e a API/CDN do AnimeFire não
 * libera CORS para github.io. Este Worker faz o mesmo papel do server.js:
 *   GET /api/health
 *   GET /api/home
 *   GET /api/browse?q=&genre=&audio=&page=
 *   GET /api/anime/:id
 *   GET /api/episode/:id
 *   GET /api/animefire/hls/:episodeId/:audio        (master; ?u= para variante/segmento)
 *
 * O vídeo fica em CDN de terceiros com CORS restrito à origem do AnimeFire;
 * o Worker busca com Referer/Origin do site original, reescreve as URIs das
 * playlists para `?u=` e repassa o corpo (com Range) sem bufferizar.
 */

const API = 'https://api.animefire.one';
const SITE = 'https://animefire.one';
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

const ALLOWED_ORIGINS = new Set([
  'https://s4guadin.github.io',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
]);

const TTL = 10 * 60 * 1000;
const cache = new Map();

const SAFE_ID = /^[A-Za-z0-9_-]{1,48}$/;
const SAFE_AUDIO = /^[a-z0-9_-]{1,24}$/i;

function safeId(value) {
  return SAFE_ID.test(String(value || ''));
}

function safeAudio(value) {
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

/* ---------- CORS ---------- */

function corsFor(request) {
  const headers = new Headers();
  const origin = request.headers.get('Origin') || '';
  if (ALLOWED_ORIGINS.has(origin)) {
    headers.set('Access-Control-Allow-Origin', origin);
    headers.set('Vary', 'Origin');
  }
  headers.set('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
  headers.set('Access-Control-Allow-Headers', 'Range, Content-Type');
  headers.set('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges');
  return headers;
}

function jsonResponse(request, payload, status = 200) {
  const headers = corsFor(request);
  headers.set('Content-Type', 'application/json; charset=utf-8');
  headers.set('Cache-Control', 'no-store');
  return new Response(JSON.stringify(payload), { status, headers });
}

function preflight(request) {
  return new Response(null, { status: 204, headers: corsFor(request) });
}

/* ---------- AnimeFire API ---------- */

async function getJson(pathname) {
  const url = `${API}${pathname}`;
  let lastErr;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': UA, Accept: 'application/json', Origin: SITE, Referer: `${SITE}/` },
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

async function home() {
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

function publicEpisode(ep) {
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

/* ---------- proxy HLS ---------- */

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

async function proxyStream(request, episodeId, audio) {
  if (!safeId(episodeId) || !safeAudio(audio)) {
    return jsonResponse(request, { error: 'parâmetros inválidos' }, 400);
  }

  let ep;
  try {
    ep = await episode(episodeId);
  } catch (err) {
    return jsonResponse(request, { error: err.message }, 502);
  }
  if (!ep) return jsonResponse(request, { error: 'episódio não encontrado' }, 404);

  const stream = ep.streams.find((item) => item.audio === audio);
  if (!stream || stream.offline || !stream.upstream) {
    return jsonResponse(request, { error: 'faixa indisponível' }, 404);
  }

  let base;
  try {
    base = new URL(stream.upstream);
  } catch {
    return jsonResponse(request, { error: 'stream inválido' }, 502);
  }
  const tokenDir = new URL('.', base).pathname;

  let target = base;
  const url = new URL(request.url);
  const u = url.searchParams.get('u');
  if (u) {
    try {
      target = new URL(u);
    } catch {
      return jsonResponse(request, { error: 'parâmetro u inválido' }, 400);
    }
    if (
      target.protocol !== 'https:' ||
      target.origin !== base.origin ||
      !target.pathname.startsWith(tokenDir)
    ) {
      return jsonResponse(request, { error: 'fora do diretório do stream' }, 403);
    }
  }

  const headers = new Headers({
    'User-Agent': UA,
    Accept: '*/*',
    Referer: `${SITE}/`,
    Origin: SITE,
  });
  const range = request.headers.get('Range');
  if (range) headers.set('Range', range);

  let upstream;
  try {
    upstream = await fetch(target.href, {
      headers,
      redirect: 'follow',
      signal: AbortSignal.timeout(20_000),
    });
  } catch (err) {
    return jsonResponse(request, { error: `cdn: ${err.message}` }, 502);
  }

  if (!upstream.ok) {
    return jsonResponse(
      request,
      { error: `cdn respondeu HTTP ${upstream.status}` },
      upstream.status === 404 ? 404 : 502,
    );
  }

  const type = String(upstream.headers.get('content-type') || '').toLowerCase();
  const isPlaylist = type.includes('mpegurl') || /\.m3u8$/i.test(target.pathname);

  const outHeaders = corsFor(request);
  outHeaders.set('Cache-Control', 'no-store');

  if (isPlaylist) {
    const text = await upstream.text();
    const out = rewritePlaylist(text, target, base, tokenDir, episodeId, audio);
    outHeaders.set('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
    return new Response(out, { status: 200, headers: outHeaders });
  }

  outHeaders.set('Content-Type', upstream.headers.get('content-type') || 'application/octet-stream');
  for (const name of ['Content-Length', 'Content-Range', 'Accept-Ranges']) {
    const value = upstream.headers.get(name);
    if (value) outHeaders.set(name, value);
  }

  return new Response(upstream.body, { status: upstream.status, headers: outHeaders });
}

/* ---------- roteador ---------- */

async function route(request) {
  if (request.method === 'OPTIONS') return preflight(request);
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return jsonResponse(request, { error: 'método não permitido' }, 405);
  }

  const url = new URL(request.url);
  const p = url.pathname;

  if (p === '/api/health') {
    return jsonResponse(request, { ok: true, provider: 'animefire', worker: true });
  }

  if (p === '/api/home') {
    try {
      return jsonResponse(request, await home());
    } catch (err) {
      return jsonResponse(request, { error: err.message }, 502);
    }
  }

  if (p === '/api/browse') {
    try {
      return jsonResponse(request, await browse({
        q: url.searchParams.get('q') || '',
        genre: url.searchParams.get('genre') || '',
        audio: url.searchParams.get('audio') || '',
        page: Math.max(1, Number(url.searchParams.get('page')) || 1),
      }));
    } catch (err) {
      return jsonResponse(request, { error: err.message }, 502);
    }
  }

  if (p.startsWith('/api/anime/')) {
    let id;
    try {
      id = decodeURIComponent(p.slice('/api/anime/'.length));
    } catch {
      return jsonResponse(request, { error: 'id inválido' }, 400);
    }
    if (!safeId(id)) return jsonResponse(request, { error: 'id inválido' }, 400);
    try {
      const data = await anime(id);
      if (!data) return jsonResponse(request, { error: 'anime não encontrado' }, 404);
      return jsonResponse(request, data);
    } catch (err) {
      return jsonResponse(request, { error: err.message }, 502);
    }
  }

  if (p.startsWith('/api/episode/')) {
    let id;
    try {
      id = decodeURIComponent(p.slice('/api/episode/'.length));
    } catch {
      return jsonResponse(request, { error: 'id inválido' }, 400);
    }
    if (!safeId(id)) return jsonResponse(request, { error: 'id inválido' }, 400);
    try {
      const data = await episode(id);
      if (!data) return jsonResponse(request, { error: 'episódio não encontrado' }, 404);
      return jsonResponse(request, publicEpisode(data));
    } catch (err) {
      return jsonResponse(request, { error: err.message }, 502);
    }
  }

  const hls = p.match(/^\/api\/animefire\/hls\/([^/]+)\/([^/]+)$/);
  if (hls) {
    let episodeId;
    let audio;
    try {
      episodeId = decodeURIComponent(hls[1]);
      audio = decodeURIComponent(hls[2]);
    } catch {
      return jsonResponse(request, { error: 'parâmetros inválidos' }, 400);
    }
    try {
      return await proxyStream(request, episodeId, audio);
    } catch (err) {
      return jsonResponse(request, { error: err.message }, 502);
    }
  }

  return jsonResponse(request, { error: 'rota inexistente' }, 404);
}

export default {
  async fetch(request) {
    try {
      return await route(request);
    } catch (err) {
      return jsonResponse(request, { error: err?.message || 'erro interno' }, 500);
    }
  },
};
