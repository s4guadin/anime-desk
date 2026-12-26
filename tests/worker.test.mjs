import test, { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/worker.js';

const ORIGIN = 'https://s4guadin.github.io';
const WORKER = 'https://anime-desk-proxy.saguasclient.workers.dev';
const CDN_MASTER = 'https://cdn.example/i/tok/master.m3u8';
const CDN_SEG = 'https://cdn.example/i/tok/seg1.ts';

const originalFetch = globalThis.fetch;
let cdnCalls = [];
let upstreamCalls = [];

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
  upstreamCalls = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = String(typeof input === 'string' ? input : input.url || input.href);
    upstreamCalls.push(url);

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

    // ----- Nexus (mangás) -----
    if (url.startsWith('https://supabase.nexusmangas.com/rest/v1/genres')) {
      return jsonResponse([{ id: 'g1', name: 'Ação' }, { id: 'g2', name: 'Romance' }]);
    }
    if (url.startsWith('https://supabase.nexusmangas.com/rest/v1/themes')) return jsonResponse([]);
    if (url.startsWith('https://supabase.nexusmangas.com/rest/v1/formats')) return jsonResponse([]);
    if (url.startsWith('https://supabase.nexusmangas.com/rest/v1/works?')) {
      if (url.includes('slug=eq.ok')) {
        return jsonResponse([{
          id: 'w1', slug: 'ok', title: 'Mangá Teste', alternative_title: 'Test', description: 'Sinopse',
          cover_url: 'works/w1/cover.webp', status: 'RELEASING', type: 'MANHWA', release_year: '2020',
          content_rating: 'SAFE', demographic: 'NONE', avg_rating: 4.2, rating_count: 5,
          scan: { id: 's1', name: 'Scan' }, work_genres: [{ genre_id: 'g1' }], work_themes: [], work_formats: [],
        }]);
      }
      if (url.includes('slug=eq.missing')) return jsonResponse([]);
      const rows = [{
        id: 'w1', slug: 'ok', title: 'Mangá Teste', alternative_title: 'Test',
        cover_url: 'works/w1/cover.webp', status: 'RELEASING', type: 'MANHWA',
        release_year: '2020', content_rating: 'SAFE', demographic: 'NONE',
        avg_rating: 4.2, rating_count: 5, created_at: '2026-01-01T00:00:00Z',
      }];
      return new Response(JSON.stringify(rows), {
        status: 206,
        headers: { 'Content-Type': 'application/json', 'Content-Range': '0-0/61' },
      });
    }
    if (url.startsWith('https://supabase.nexusmangas.com/rest/v1/chapters?')) {
      return jsonResponse([
        { id: 'c1', work_id: 'w1', number: 1, chapter_label: null, title: null, published_at: '2026-01-01', is_novel: false },
        { id: 'c2', work_id: 'w1', number: 2, chapter_label: null, title: 'Dois', published_at: '2026-01-02', is_novel: false },
      ]);
    }
    if (url.startsWith('https://supabase.nexusmangas.com/rest/v1/rpc/get_chapter_counts_by_work')) {
      return jsonResponse([{ work_id: 'w1', chapter_count: 12 }]);
    }
    if (url === 'https://supabase.nexusmangas.com/functions/v1/read-chapter') {
      const payload = JSON.parse(String(init.body || '{}'));
      if (payload.chapterId === '11111111-1111-4111-8111-111111111111') {
        return jsonResponse({
          success: true,
          access: { allowed: true, reason: 'ALLOWED' },
          chapter: {
            id: '11111111-1111-4111-8111-111111111111', work_id: 'w1', number: 1, chapter_label: null, title: null,
            pages: ['https://assets.nexusmangas.com/works/w1/chapters/1/p_0_h.webp'],
            page_count: 1, content: null, is_novel: false, author_note: null, views: 3,
          },
          work: { id: 'w1', slug: 'ok', title: 'Mangá Teste', cover_url: 'works/w1/cover.webp' },
          allChapters: [
            { id: '11111111-1111-4111-8111-111111111111', work_id: 'w1', number: 1, chapter_label: null, title: null },
            { id: '22222222-2222-4222-8222-222222222222', work_id: 'w1', number: 2, chapter_label: null, title: 'Dois' },
          ],
        });
      }
      return jsonResponse({ error: 'not found' }, 404);
    }

    // ----- Manga Livre (mangás) -----
    if (url.startsWith('https://mangalivre.blog/wp-json/wp/v2/manga?per_page=100&page=1')) {
      return new Response(JSON.stringify([
        {
          id: 1, slug: 'blue-lock', date: '2026-10-07T12:25:59', featured_media: 11,
          title: { rendered: 'Blue Lock' }, class_list: ['manga', 'genre-acao'],
        },
        {
          id: 2, slug: 'obra-adulta', date: '2026-12-01T00:00:00', featured_media: 0,
          title: { rendered: 'Obra Adulta' }, class_list: ['manga', 'genre-hentai'],
        },
      ]), {
        status: 200,
        headers: { 'Content-Type': 'application/json', 'x-wp-totalpages': '1', 'x-wp-total': '2' },
      });
    }
    if (url.startsWith('https://mangalivre.blog/wp-json/wp/v2/media?')) {
      return jsonResponse([{ id: 11, source_url: 'https://mangalivre.blog/cover.webp' }]);
    }
    if (url === 'https://mangalivre.blog/manga/blue-lock/') {
      return new Response(
        '<html><body><div data-manga-id="1"></div>' +
        '<h1 class="manga-title">Blue Lock</h1>' +
        '<img src="https://mangalivre.blog/cover.webp" class="manga-cover-image">' +
        '<span class="meta-label">Status:</span><span class="meta-value">Em Andamento</span>' +
        '<ul><li class="chapter-item">' +
        '<a href="https://mangalivre.blog/capitulo/blue-capitulo-1/" class="chapter-link">' +
        '<span class="chapter-number"> Capítulo 1 </span></a>' +
        '<span class="chapter-date">há 2 dias</span></li></ul></body></html>',
        { status: 200, headers: { 'Content-Type': 'text/html' } },
      );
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

/* ---------- mangás (Nexus) ---------- */

test('GET /api/manga lista mangás normalizados com total e genêros', async () => {
  const res = await worker.fetch(req('/api/manga?genre=Ação&page=1'));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.total, 61);
  assert.equal(body.pages, 3);
  assert.deepEqual(body.genres, ['Ação', 'Romance']);
  assert.equal(body.results[0].title, 'Mangá Teste');
  assert.equal(body.results[0].cover, 'https://assets.nexusmangas.com/works/w1/cover.webp');
  assert.equal(body.results[0].chaptersCount, 12);
});

test('GET /api/manga?nsfw=0 filtra obras 18+ no Nexus; sem o parâmetro mostra tudo', async () => {
  const res = await worker.fetch(req('/api/manga?nsfw=0&page=1'));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.nsfw, false);
  assert.equal(body.results[0].nsfw, false);
  const works = decodeURIComponent(upstreamCalls.find((url) => url.includes('/rest/v1/works?')) || '');
  assert.ok(works.includes('content_ratings=not.ov.{ADULT,EROTICA,SEXUAL_VIOLENCE}'));

  upstreamCalls = [];
  const all = await worker.fetch(req('/api/manga?page=2'));
  assert.equal(all.status, 200);
  assert.equal((await all.json()).nsfw, true);
  const worksAll = upstreamCalls.find((url) => url.includes('/rest/v1/works?')) || '';
  assert.ok(!worksAll.includes('content_ratings='));
});

test('GET /api/manga/work valida slug, 404 e 200 com capítulos', async () => {
  const invalid = await worker.fetch(req('/api/manga/work/id!invalido'));
  assert.equal(invalid.status, 400);

  const missing = await worker.fetch(req('/api/manga/work/missing'));
  assert.equal(missing.status, 404);

  const ok = await worker.fetch(req('/api/manga/work/ok'));
  assert.equal(ok.status, 200);
  const body = await ok.json();
  assert.equal(body.title, 'Mangá Teste');
  assert.equal(body.nsfw, false);
  assert.deepEqual(body.genres, ['Ação']);
  assert.deepEqual(body.chapters.map((c) => c.id), ['c1', 'c2']);
});

test('GET /api/manga/chapter devolve páginas, vizinhos e valida id', async () => {
  const invalid = await worker.fetch(req('/api/manga/chapter/nao-e-uuid'));
  assert.equal(invalid.status, 400);

  const missing = await worker.fetch(req('/api/manga/chapter/22222222-2222-4222-8222-222222222222'));
  assert.equal(missing.status, 404);

  const ok = await worker.fetch(req('/api/manga/chapter/11111111-1111-4111-8111-111111111111'));
  assert.equal(ok.status, 200);
  const body = await ok.json();
  assert.equal(body.chapter.pages[0], 'https://assets.nexusmangas.com/works/w1/chapters/1/p_0_h.webp');
  assert.equal(body.work.title, 'Mangá Teste');
  assert.equal(body.next.id, '22222222-2222-4222-8222-222222222222');
  assert.equal(body.prev, null);
});

test('GET /api/manga?host=mangalivre usa o host Manga Livre e prefixa ids com ml:', async () => {
  const bad = await worker.fetch(req('/api/manga?host=desconhecido'));
  assert.equal(bad.status, 400);

  const res = await worker.fetch(req('/api/manga?host=mangalivre&nsfw=0&page=1'));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.host, 'mangalivre');
  assert.equal(body.total, 1);
  assert.equal(body.results[0].slug, 'ml:blue-lock');
  assert.equal(body.results[0].id, 'ml:1');
  assert.equal(body.results[0].cover, 'https://mangalivre.blog/cover.webp');

  const workRes = await worker.fetch(req('/api/manga/work/ml:blue-lock'));
  assert.equal(workRes.status, 200);
  const work = await workRes.json();
  assert.equal(work.id, 'ml:1');
  assert.equal(work.slug, 'ml:blue-lock');
  assert.equal(work.status, 'RELEASING');
  assert.equal(work.chapters[0].id, 'ml:blue-capitulo-1');
});
