import test, { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/worker.js';

const ORIGIN = 'https://s4guadin.github.io';
const WORKER = 'https://anime-desk-proxy.saguasclient.workers.dev';
const CDN_MASTER = 'https://cdn.example/i/tok/master.m3u8';
const CDN_SEG = 'https://cdn.example/i/tok/seg1.ts';

const originalFetch = globalThis.fetch;
let cdnCalls = [];

function apiHome() {
  return {
    data: {
      hero: { items: [{ id: 'h1', titles: { BR: 'Destaque' }, synopsis: 'sin', backdrop_src: 'b.jpg', published_at: '2024-01-01' }] },
      carousels: [{ key: 'new', title: 'Novos', items: [{ id: 'a2', titles: { BR: 'Anime 2' }, poster_src: 'c.jpg', published_at: '2023-01-01' }] }],
    },
  };
}

function apiEpisode(id) {
  return {
    data: {
      id,
      title: 'Piloto',
      anime: { id: 'abc', titles: { BR: 'Ficha' }, poster_src: 'p.jpg' },
      season: 1,
      number: 1,
      audio: 'dublado',
      streams: [
        { audio: 'dublado', url: CDN_MASTER, is_offline: false, qualities: ['720p'] },
      ],
      nextEpisode: { id: 'e2', season: 1, number: 2, title: 'Dois', audio: 'dublado' },
    },
  };
}

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

beforeEach(() => {
  cdnCalls = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = String(typeof input === 'string' ? input : input.url || input.href);

    if (url.startsWith('https://api.animefire.one/home')) return jsonResponse(apiHome());
    if (url.startsWith('https://api.animefire.one/animes?page=1')) {
      return jsonResponse({ meta: { genres: ['Ação'] } });
    }
    if (url.startsWith('https://api.animefire.one/animes/pesquisar')) {
      return jsonResponse({
        data: [{ id: 'a1', titles: { BR: 'Achado' }, poster_src: 'p.jpg', published_at: '2024-01-01' }],
        meta: { current_page: 1, last_page: 1, total: 1, genres: ['Ação'] },
      });
    }
    if (url.startsWith('https://api.animefire.one/anime/ok')) {
      return jsonResponse({
        data: {
          hero: { id: 'ok', titles: { BR: 'Ficha OK' }, poster_src: 'p.jpg', published_at: '2021-01-01' },
          seasons: [],
          episodes: [{ id: 'e1', season: 1, number: 1, title: 'Piloto' }],
        },
      });
    }
    if (url.startsWith('https://api.animefire.one/anime/missing')) return jsonResponse({}, 404);
    if (url.startsWith('https://api.animefire.one/episode/ep1')) {
      return jsonResponse(apiEpisode('ep1'));
    }
    if (url === CDN_MASTER) {
      cdnCalls.push({ url, headers: init.headers });
      return new Response('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=800000\n720p/index.m3u8\n', {
        status: 200,
        headers: { 'Content-Type': 'application/vnd.apple.mpegurl' },
      });
    }
    if (url === CDN_SEG) {
      cdnCalls.push({ url, headers: init.headers });
      return new Response(new Uint8Array([1, 2, 3, 4]), {
        status: 206,
        headers: {
          'Content-Type': 'video/mp2t',
          'Content-Range': 'bytes 0-3/100',
          'Content-Length': '4',
          'Accept-Ranges': 'bytes',
        },
      });
    }
    return jsonResponse({}, 404);
  };
});

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function req(path, init = {}) {
  return new Request(`${WORKER}${path}`, {
    ...init,
    headers: { Origin: ORIGIN, ...(init.headers || {}) },
  });
}

test('GET /api/health responde ok e ecoa CORS só da origem permitida', async () => {
  const ok = await worker.fetch(req('/api/health'));
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get('Access-Control-Allow-Origin'), ORIGIN);
  const body = await ok.json();
  assert.equal(body.ok, true);
  assert.equal(body.provider, 'animefire');

  const evil = await worker.fetch(new Request(`${WORKER}/api/health`, { headers: { Origin: 'https://evil.example' } }));
  assert.equal(evil.status, 200);
  assert.equal(evil.headers.get('Access-Control-Allow-Origin'), null);
});

test('OPTIONS responde 204; POST responde 405; rota desconhecida 404', async () => {
  const pre = await worker.fetch(req('/api/home', { method: 'OPTIONS' }));
  assert.equal(pre.status, 204);
  assert.match(pre.headers.get('Access-Control-Allow-Methods') || '', /GET/);

  const post = await worker.fetch(req('/api/home', { method: 'POST' }));
  assert.equal(post.status, 405);

  const nope = await worker.fetch(req('/api/nao-existe'));
  assert.equal(nope.status, 404);
  assert.equal((await nope.json()).error, 'rota inexistente');
});

test('GET /api/home devolve hero, fileiras e gêneros normalizados', async () => {
  const res = await worker.fetch(req('/api/home'));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.hero[0].title, 'Destaque');
  assert.equal(body.rows[0].items[0].title, 'Anime 2');
  const dec2000 = body.rows.find((row) => row.key === 'decade-2000');
  assert.ok(dec2000 && dec2000.items.length > 0, 'fileira dos anos 2000 veio do dataset');
  assert.ok(dec2000.items.every((item) => Number(item.year) >= 2000 && Number(item.year) <= 2009));
  assert.deepEqual(body.genres, ['Ação']);
});

test('GET /api/browse repassa q e pagina', async () => {
  const res = await worker.fetch(req('/api/browse?q=achado&page=1'));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.results[0].title, 'Achado');
  assert.equal(body.query, 'achado');
});

test('GET /api/anime valida id, devolve 404 e 200', async () => {
  const invalid = await worker.fetch(req('/api/anime/id!invalido'));
  assert.equal(invalid.status, 400);

  const missing = await worker.fetch(req('/api/anime/missing'));
  assert.equal(missing.status, 404);

  const ok = await worker.fetch(req('/api/anime/ok'));
  assert.equal(ok.status, 200);
  const body = await ok.json();
  assert.equal(body.title, 'Ficha OK');
  assert.equal(body.episodes[0].title, 'Piloto');
});

test('GET /api/episode troca o CDN pelo caminho do proxy', async () => {
  const res = await worker.fetch(req('/api/episode/ep1'));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.streams[0].src, '/api/animefire/hls/ep1/dublado');
  assert.equal(body.nextEpisode.id, 'e2');
});

test('proxy HLS: master reescrito com Referer/Origin do site original', async () => {
  const res = await worker.fetch(req('/api/animefire/hls/ep1/dublado'));
  assert.equal(res.status, 200);
  assert.match(res.headers.get('Content-Type') || '', /mpegurl/);
  const text = await res.text();
  assert.match(text, /^#EXTM3U/);
  assert.ok(
    text.includes('/api/animefire/hls/ep1/dublado?u=' + encodeURIComponent('https://cdn.example/i/tok/720p/index.m3u8')),
  );

  assert.equal(cdnCalls.length, 1);
  const headers = cdnCalls[0].headers;
  assert.equal(headers.get('Referer'), 'https://animefire.one/');
  assert.equal(headers.get('Origin'), 'https://animefire.one');
});

test('proxy HLS: segmento com Range repassa 206 e cabeçalhos', async () => {
  const res = await worker.fetch(
    req('/api/animefire/hls/ep1/dublado?u=' + encodeURIComponent(CDN_SEG), {
      headers: { Range: 'bytes=0-3' },
    }),
  );
  assert.equal(res.status, 206);
  assert.equal(res.headers.get('Content-Type'), 'video/mp2t');
  assert.equal(res.headers.get('Content-Range'), 'bytes 0-3/100');
  assert.equal(res.headers.get('Accept-Ranges'), 'bytes');
  const bytes = new Uint8Array(await res.arrayBuffer());
  assert.deepEqual([...bytes], [1, 2, 3, 4]);

  assert.equal(cdnCalls[0].headers.get('Range'), 'bytes=0-3');
});

test('proxy HLS: ?u= fora do host/diretório é 403, inválido é 400', async () => {
  const otherHost = await worker.fetch(
    req('/api/animefire/hls/ep1/dublado?u=' + encodeURIComponent('https://evil.example/i/tok/seg1.ts')),
  );
  assert.equal(otherHost.status, 403);

  const otherDir = await worker.fetch(
    req('/api/animefire/hls/ep1/dublado?u=' + encodeURIComponent('https://cdn.example/i/outro/seg1.ts')),
  );
  assert.equal(otherDir.status, 403);

  const invalid = await worker.fetch(req('/api/animefire/hls/ep1/dublado?u=:::'));
  assert.equal(invalid.status, 400);

  const badAudio = await worker.fetch(req('/api/animefire/hls/ep1/dublado%2F..'));
  assert.equal(badAudio.status, 400);
});
