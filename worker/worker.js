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
 *   GET /api/comments/:animeId                      (comentários do anime)
 *   POST /api/comments/:animeId                     (corpo JSON: { name, text })
 *   GET /api/manga?q=&genre=&type=&status=&sort=&page=   catálogo de mangás
 *   GET /api/manga/work/:slug                       ficha + capítulos
 *   GET /api/manga/chapter/:chapterId               páginas do capítulo
 *
 * A lógica de catálogo e a reescrita das playlists vivem em
 * `shared/animefire-core.js`, compartilhadas com o servidor Node. Aqui fica o
 * transporte: CORS, roteador e `Response` com o corpo em stream (Range).
 * Comentários usam o KV binding `COMMENTS` (wrangler.toml).
 */

import {
  createAnimefire,
  isPlaylistTarget,
  resolveStreamTarget,
  rewritePlaylist,
  upstreamRequestHeaders,
} from '../shared/animefire-core.js';
import {
  COMMENTS_PER_ANIME,
  COMMENT_INTERVAL_MS,
  hashIp,
  makeCommentId,
  normalizeComment,
  parseCommentList,
  validateComment,
} from '../shared/comments.js';
import { createNexus } from '../shared/nexus-core.js';

const provider = createAnimefire();
const manga = createNexus();

const COMMENT_KEY = (animeId) => `comments:${animeId}`;
const RATE_KEY = (hash) => `rate:${hash}`;

const ALLOWED_ORIGINS = new Set([
  'https://s4guadin.github.io',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
]);

/* ---------- CORS ---------- */

function corsFor(request) {
  const headers = new Headers();
  const origin = request.headers.get('Origin') || '';
  if (ALLOWED_ORIGINS.has(origin)) {
    headers.set('Access-Control-Allow-Origin', origin);
    headers.set('Vary', 'Origin');
  }
  headers.set('Access-Control-Allow-Methods', 'GET, HEAD, POST, OPTIONS');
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

/* ---------- proxy HLS ---------- */

async function proxyStream(request, episodeId, audio) {
  if (!provider.safeId(episodeId) || !provider.safeAudio(audio)) {
    return jsonResponse(request, { error: 'parâmetros inválidos' }, 400);
  }

  let ep;
  try {
    ep = await provider.episode(episodeId);
  } catch (err) {
    return jsonResponse(request, { error: err.message }, 502);
  }
  if (!ep) return jsonResponse(request, { error: 'episódio não encontrado' }, 404);

  const stream = ep.streams.find((item) => item.audio === audio);
  if (!stream || stream.offline || !stream.upstream) {
    return jsonResponse(request, { error: 'faixa indisponível' }, 404);
  }

  const url = new URL(request.url);
  const resolved = resolveStreamTarget(stream.upstream, url.searchParams.get('u'));
  if (!resolved.ok) return jsonResponse(request, { error: resolved.error }, resolved.status);
  const { base, tokenDir, target } = resolved;

  const headers = new Headers(
    upstreamRequestHeaders({
      site: provider.site,
      userAgent: provider.userAgent,
      range: request.headers.get('Range'),
    }),
  );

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

  const outHeaders = corsFor(request);
  outHeaders.set('Cache-Control', 'no-store');

  if (isPlaylistTarget(target, upstream.headers.get('content-type'))) {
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

/* ---------- comentários (KV) ---------- */

function commentsKv(env) {
  return env && env.COMMENTS && typeof env.COMMENTS.get === 'function' ? env.COMMENTS : null;
}

async function readComments(kv, animeId) {
  const raw = await kv.get(COMMENT_KEY(animeId));
  return parseCommentList(raw || '[]');
}

async function addComment(request, env, animeId) {
  const kv = commentsKv(env);
  if (!kv) return jsonResponse(request, { error: 'comentários indisponíveis' }, 503);

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse(request, { error: 'json inválido' }, 400);
  }

  const check = validateComment(body);
  if (!check.ok) return jsonResponse(request, { error: check.error }, check.status);

  const ipHash = await hashIp(request.headers.get('CF-Connecting-IP') || 'anon');
  const lastPost = Number(await kv.get(RATE_KEY(ipHash))) || 0;
  if (Date.now() - lastPost < COMMENT_INTERVAL_MS) {
    return jsonResponse(request, { error: 'aguarde alguns segundos para comentar de novo' }, 429);
  }
  await kv.put(RATE_KEY(ipHash), String(Date.now()), {
    expirationTtl: Math.max(60, Math.ceil(COMMENT_INTERVAL_MS / 1000)),
  });

  const current = await readComments(kv, animeId);
  const comment = normalizeComment({
    id: makeCommentId(),
    name: check.name,
    text: check.text,
    at: Date.now(),
  });
  const next = [comment, ...current].slice(0, COMMENTS_PER_ANIME);
  await kv.put(COMMENT_KEY(animeId), JSON.stringify(next));

  return jsonResponse(request, { comment, total: next.length }, 201);
}

/* ---------- roteador ---------- */

async function route(request, env = {}) {
  if (request.method === 'OPTIONS') return preflight(request);

  const url = new URL(request.url);
  const p = url.pathname;

  const commentsMatch = p.match(/^\/api\/comments\/([^/]+)$/);
  if (commentsMatch) {
    let animeId;
    try {
      animeId = decodeURIComponent(commentsMatch[1]);
    } catch {
      return jsonResponse(request, { error: 'id inválido' }, 400);
    }
    if (!provider.safeId(animeId)) return jsonResponse(request, { error: 'id inválido' }, 400);

    const kv = commentsKv(env);
    if (!kv) return jsonResponse(request, { error: 'comentários indisponíveis' }, 503);

    if (request.method === 'GET' || request.method === 'HEAD') {
      try {
        const comments = await readComments(kv, animeId);
        return jsonResponse(request, { comments, total: comments.length });
      } catch (err) {
        return jsonResponse(request, { error: err.message }, 502);
      }
    }
    if (request.method === 'POST') {
      try {
        return await addComment(request, env, animeId);
      } catch (err) {
        return jsonResponse(request, { error: err.message }, 502);
      }
    }
    return jsonResponse(request, { error: 'método não permitido' }, 405);
  }

  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return jsonResponse(request, { error: 'método não permitido' }, 405);
  }

  if (p === '/api/health') {
    return jsonResponse(request, { ok: true, provider: 'animefire', worker: true });
  }

  if (p === '/api/home') {
    try {
      return jsonResponse(request, await provider.home());
    } catch (err) {
      return jsonResponse(request, { error: err.message }, 502);
    }
  }

  if (p === '/api/browse') {
    try {
      return jsonResponse(request, await provider.browse({
        q: url.searchParams.get('q') || '',
        genre: url.searchParams.get('genre') || '',
        audio: url.searchParams.get('audio') || '',
        page: Math.max(1, Number(url.searchParams.get('page')) || 1),
      }));
    } catch (err) {
      return jsonResponse(request, { error: err.message }, 502);
    }
  }

  if (p === '/api/manga') {
    try {
      return jsonResponse(request, await manga.list({
        q: url.searchParams.get('q') || '',
        genre: url.searchParams.get('genre') || '',
        type: url.searchParams.get('type') || '',
        status: url.searchParams.get('status') || '',
        sort: url.searchParams.get('sort') || 'recent',
        page: Math.max(1, Number(url.searchParams.get('page')) || 1),
      }));
    } catch (err) {
      return jsonResponse(request, { error: err.message }, 502);
    }
  }

  if (p.startsWith('/api/manga/work/')) {
    let ref;
    try {
      ref = decodeURIComponent(p.slice('/api/manga/work/'.length));
    } catch {
      return jsonResponse(request, { error: 'slug inválido' }, 400);
    }
    if (!manga.safeWorkRef(ref)) return jsonResponse(request, { error: 'slug inválido' }, 400);
    try {
      const data = await manga.work(ref);
      if (!data) return jsonResponse(request, { error: 'mangá não encontrado' }, 404);
      return jsonResponse(request, data);
    } catch (err) {
      return jsonResponse(request, { error: err.message }, 502);
    }
  }

  if (p.startsWith('/api/manga/chapter/')) {
    let id;
    try {
      id = decodeURIComponent(p.slice('/api/manga/chapter/'.length));
    } catch {
      return jsonResponse(request, { error: 'id inválido' }, 400);
    }
    if (!manga.safeChapterId(id)) return jsonResponse(request, { error: 'id inválido' }, 400);
    try {
      const data = await manga.chapter(id);
      if (!data) return jsonResponse(request, { error: 'capítulo não encontrado' }, 404);
      if (!data.access.allowed) {
        return jsonResponse(request, { error: 'capítulo bloqueado', reason: data.access.reason }, 403);
      }
      return jsonResponse(request, data);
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
    if (!provider.safeId(id)) return jsonResponse(request, { error: 'id inválido' }, 400);
    try {
      const data = await provider.anime(id);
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
    if (!provider.safeId(id)) return jsonResponse(request, { error: 'id inválido' }, 400);
    try {
      const data = await provider.episode(id);
      if (!data) return jsonResponse(request, { error: 'episódio não encontrado' }, 404);
      return jsonResponse(request, provider.publicEpisode(data));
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
  async fetch(request, env = {}) {
    try {
      return await route(request, env);
    } catch (err) {
      return jsonResponse(request, { error: err?.message || 'erro interno' }, 500);
    }
  },
};
