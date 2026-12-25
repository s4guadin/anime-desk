import test from 'node:test';
import assert from 'node:assert/strict';
import {
  NSFW_RATINGS_FILTER,
  allowNsfwParam,
  assetUrl,
  cleanSearch,
  createNexus,
  isNsfwWork,
  normalizeReaderPayload,
  parseContentRange,
  safeChapterId,
  safeWorkRef,
} from '../shared/nexus-core.js';

const SUPABASE = 'https://supabase.nexusmangas.com';
const CHAPTER_ID = '11111111-1111-4111-8111-111111111111';
const WORK_ID = '22222222-2222-4222-8222-222222222222';

function json(payload, status = 200, headers = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

function stubFetch(handlers) {
  const calls = [];
  const fn = async (url, init = {}) => {
    const href = String(url);
    calls.push({ url: href, init, headers: new Headers(init.headers || {}) });
    for (const handler of handlers) {
      const res = handler(href, init);
      if (res) return res;
    }
    return json({}, 404);
  };
  fn.calls = calls;
  return fn;
}

function workRow(overrides = {}) {
  return {
    id: 'w1',
    slug: 'bleach',
    title: 'Bleach',
    alternative_title: 'BLEACH',
    cover_url: 'works/w1/cover_timeline/cover_1.webp',
    status: 'COMPLETED',
    type: 'MANGA',
    release_year: '2001',
    content_rating: 'GORE',
    demographic: 'SHOUNEN',
    avg_rating: 4.5,
    rating_count: 12,
    created_at: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

const GENRES = [{ id: 'g1', name: 'Ação' }, { id: 'g2', name: 'Romance' }];

/* ---------- helpers puros ---------- */

test('parseContentRange lê totais e aceita "*"', () => {
  assert.deepEqual(parseContentRange('0-29/1032'), { start: 0, end: 29, total: 1032 });
  assert.deepEqual(parseContentRange('30-59/61'), { start: 30, end: 59, total: 61 });
  assert.deepEqual(parseContentRange('*/0'), { start: 0, end: 0, total: 0 });
  assert.deepEqual(parseContentRange('*/1032'), { start: 0, end: 0, total: 1032 });
  assert.deepEqual(parseContentRange('lixo'), { start: 0, end: 0, total: null });
});

test('assetUrl transforma caminho do Storage em URL absoluta do CDN', () => {
  assert.equal(assetUrl('works/a/c.webp'), 'https://assets.nexusmangas.com/works/a/c.webp');
  assert.equal(assetUrl('/works/a/c.webp'), 'https://assets.nexusmangas.com/works/a/c.webp');
  assert.equal(assetUrl('https://assets.nexusmangas.com/x.webp'), 'https://assets.nexusmangas.com/x.webp');
  assert.equal(assetUrl(''), '');
});

test('cleanSearch remove caracteres que quebram o filtro or do PostgREST', () => {
  assert.equal(cleanSearch('  bleach  '), 'bleach');
  assert.equal(cleanSearch('a,b(c)*d:"e"'), 'a b c d e');
  assert.equal(cleanSearch('x'.repeat(200)).length, 80);
});

test('isNsfwWork e allowNsfwParam definem o conteúdo adulto e o parâmetro nsfw', () => {
  assert.equal(isNsfwWork({ content_rating: 'ADULT' }), true);
  assert.equal(isNsfwWork({ content_rating: 'EROTICA' }), true);
  assert.equal(isNsfwWork({ content_rating: 'SEXUAL_VIOLENCE' }), true);
  assert.equal(isNsfwWork({ content_rating: 'GORE', content_ratings: ['GORE', 'EROTICA'] }), true);
  assert.equal(isNsfwWork({ content_rating: 'GORE', content_ratings: ['GORE', 'SUGGESTIVE'] }), false);
  assert.equal(isNsfwWork({ content_rating: 'SUGGESTIVE' }), false);
  assert.equal(isNsfwWork({ content_rating: 'SAFE' }), false);
  assert.equal(isNsfwWork(null), false);

  assert.equal(allowNsfwParam(undefined), true, 'sem parâmetro mostra tudo');
  assert.equal(allowNsfwParam(''), true);
  assert.equal(allowNsfwParam('1'), true);
  assert.equal(allowNsfwParam('true'), true);
  assert.equal(allowNsfwParam('0'), false);
  assert.equal(allowNsfwParam(0), false);
  assert.equal(allowNsfwParam('false'), false);
  assert.equal(allowNsfwParam('off'), false);
  assert.equal(allowNsfwParam('no'), false);
  assert.equal(NSFW_RATINGS_FILTER, 'not.ov.{ADULT,EROTICA,SEXUAL_VIOLENCE}');
});

test('validadores de ref e de chapterId', () => {
  assert.equal(safeWorkRef('bleach'), true);
  assert.equal(safeWorkRef('este-monstro-quer-me-devorar'), true);
  assert.equal(safeWorkRef(CHAPTER_ID), true);
  assert.equal(safeWorkRef('id!invalido'), false);
  assert.equal(safeWorkRef(''), false);
  assert.equal(safeChapterId(CHAPTER_ID), true);
  assert.equal(safeChapterId('bleach'), false);
});

/* ---------- list ---------- */

test('list consulta works com count e normaliza cartões + contagem de capítulos', async () => {
  const fetchImpl = stubFetch([
    (url) => (url.includes('/rest/v1/genres?') ? json(GENRES) : null),
    (url) => (url.includes('/rest/v1/works?') ? json([workRow()], 206, { 'content-range': '0-0/1032' }) : null),
    (url) => (url.includes('/rpc/get_chapter_counts_by_work') ? json([{ work_id: 'w1', chapter_count: 99 }]) : null),
  ]);
  const nexus = createNexus({ fetchImpl, anonKey: 'anon-key-teste' });

  const out = await nexus.list({});
  assert.equal(out.total, 1032);
  assert.equal(out.pages, 35);
  assert.equal(out.page, 1);
  assert.deepEqual(out.genres, ['Ação', 'Romance']);
  assert.equal(out.results.length, 1);

  const card = out.results[0];
  assert.equal(card.id, 'w1');
  assert.equal(card.slug, 'bleach');
  assert.equal(card.title, 'Bleach');
  assert.equal(card.cover, 'https://assets.nexusmangas.com/works/w1/cover_timeline/cover_1.webp');
  assert.equal(card.year, 2001);
  assert.equal(card.status, 'COMPLETED');
  assert.equal(card.type, 'MANGA');
  assert.equal(card.chaptersCount, 99);

  const worksCall = fetchImpl.calls.find((call) => call.url.includes('/rest/v1/works?'));
  assert.ok(worksCall);
  const decoded = decodeURIComponent(worksCall.url);
  assert.ok(decoded.includes('limit=30'));
  assert.ok(decoded.includes('offset=0'));
  assert.ok(decoded.includes('order=created_at.desc'));
  assert.equal(worksCall.headers.get('apikey'), 'anon-key-teste');
  assert.equal(worksCall.headers.get('Authorization'), 'Bearer anon-key-teste');
  assert.equal(worksCall.headers.get('Prefer'), 'count=exact');
});

test('list aplica busca, gênero, tipo, status, ordenação e página', async () => {
  const fetchImpl = stubFetch([
    (url) => (url.includes('/rest/v1/genres?') ? json(GENRES) : null),
    (url) => (url.includes('/rest/v1/works?') ? json([workRow({ id: 'w2' })], 206, { 'content-range': '30-30/61' }) : null),
    (url) => (url.includes('/rpc/get_chapter_counts_by_work') ? json([]) : null),
  ]);
  const nexus = createNexus({ fetchImpl });

  const out = await nexus.list({
    q: 'bleach',
    genre: 'Ação',
    type: 'MANHWA',
    status: 'RELEASING',
    sort: 'rating',
    page: 2,
  });

  assert.equal(out.page, 2);
  assert.equal(out.pages, 3);
  assert.equal(out.total, 61);

  const worksCall = fetchImpl.calls.find((call) => call.url.includes('/rest/v1/works?'));
  const decoded = decodeURIComponent(worksCall.url).replace(/\+/g, ' ');
  assert.ok(decoded.includes('work_genres!inner(genre_id)'));
  assert.ok(decoded.includes('work_genres.genre_id=eq.g1'));
  assert.ok(decoded.includes('or=(title.ilike.*bleach*,alternative_title.ilike.*bleach*,author.ilike.*bleach*,artist.ilike.*bleach*)'));
  assert.ok(decoded.includes('type=eq.MANHWA'));
  assert.ok(decoded.includes('status=eq.RELEASING'));
  assert.ok(decoded.includes('order=avg_rating.desc.nullslast,rating_count.desc'));
  assert.ok(decoded.includes('limit=30'));
  assert.ok(decoded.includes('offset=30'));
});

test('list ignora tipo/status desconhecidos e devolve vazio para gênero inexistente', async () => {
  const fetchImpl = stubFetch([
    (url) => (url.includes('/rest/v1/genres?') ? json(GENRES) : null),
  ]);
  const nexus = createNexus({ fetchImpl });

  const out = await nexus.list({ genre: 'Inexistente', type: 'XYZ', status: 'NADA', sort: 'nada' });
  assert.equal(out.total, 0);
  assert.equal(out.results.length, 0);
  assert.equal(out.sort, 'recent');
  assert.equal(fetchImpl.calls.filter((call) => call.url.includes('/works?')).length, 0);
});

test('list usa cache para consultas repetidas', async () => {
  let workCalls = 0;
  const fetchImpl = stubFetch([
    (url) => (url.includes('/rest/v1/genres?') ? json(GENRES) : null),
    (url) => {
      if (!url.includes('/rest/v1/works?')) return null;
      workCalls += 1;
      return json([workRow()], 206, { 'content-range': '0-0/1' });
    },
    (url) => (url.includes('/rpc/get_chapter_counts_by_work') ? json([]) : null),
  ]);
  const nexus = createNexus({ fetchImpl });
  await nexus.list({});
  await nexus.list({});
  assert.equal(workCalls, 1);
});

/* ---------- NSFW ---------- */

test('list marca cartões NSFW e, com nsfw=0, filtra o rating e esconde o gênero Hentai', async () => {
  const genres = [{ id: 'g1', name: 'Ação' }, { id: 'g2', name: 'Hentai' }];
  const rows = [
    { ...workRow({ id: 'safe' }), work_genres: [{ genre_id: 'g1' }] },
    { ...workRow({ id: 'adult', content_rating: 'ADULT', content_ratings: ['ADULT'] }), work_genres: [{ genre_id: 'g1' }] },
    { ...workRow({ id: 'hentai', content_rating: 'SAFE', content_ratings: ['SAFE'] }), work_genres: [{ genre_id: 'g2' }] },
    { ...workRow({ id: 'erotica', content_rating: 'GORE', content_ratings: ['GORE', 'EROTICA'] }), work_genres: [{ genre_id: 'g1' }] },
  ];
  const fetchImpl = stubFetch([
    (url) => (url.includes('/rest/v1/genres?') ? json(genres) : null),
    (url) => (url.includes('/rest/v1/works?') ? json(rows, 206, { 'content-range': '0-3/4' }) : null),
    (url) => (url.includes('/rpc/get_chapter_counts_by_work') ? json([]) : null),
  ]);
  const nexus = createNexus({ fetchImpl });

  const hidden = await nexus.list({ nsfw: '0' });
  assert.equal(hidden.nsfw, false);
  assert.deepEqual(hidden.genres, ['Ação'], 'Hentai some da lista de gêneros');
  assert.deepEqual(hidden.results.map((card) => card.nsfw), [false, true, true, true]);

  const worksCall = fetchImpl.calls.find((call) => call.url.includes('/rest/v1/works?'));
  const decoded = decodeURIComponent(worksCall.url);
  assert.ok(decoded.includes(`content_ratings=${NSFW_RATINGS_FILTER}`));
  // GORE e SUGGESTIVE continuam visíveis no filtro
  assert.ok(!NSFW_RATINGS_FILTER.includes('GORE'));
  assert.ok(!NSFW_RATINGS_FILTER.includes('SUGGESTIVE'));

  // nsfw=1 (padrão) usa cache separado e não filtra
  const callsBefore = fetchImpl.calls.length;
  const shown = await nexus.list({ nsfw: '1' });
  assert.equal(shown.nsfw, true);
  assert.deepEqual(shown.genres, ['Ação', 'Hentai']);
  assert.deepEqual(shown.results.map((card) => card.nsfw), [false, true, true, true]);
  assert.ok(fetchImpl.calls.length > callsBefore, 'não reaproveita o cache do filtro');
  const worksAll = fetchImpl.calls.filter((call) => call.url.includes('/rest/v1/works?')).at(-1);
  assert.ok(!worksAll.url.includes('content_ratings='));

  // cache por modo
  await nexus.list({ nsfw: false });
  assert.equal(fetchImpl.calls.filter((call) => call.url.includes('/rest/v1/works?')).length, 2);
});

test('work e leitor levam o selo nsfw (rating adulto ou gênero Hentai)', async () => {
  const genres = [{ id: 'g1', name: 'Ação' }, { id: 'g2', name: 'Hentai' }];
  const detail = {
    ...workRow({ id: 'w9', slug: 'adulto', content_rating: 'SAFE', content_ratings: ['SAFE'] }),
    description: 'Sinopse', author: 'A', artist: 'A', is_licensed: false, official_url: null,
    scan: null, work_genres: [{ genre_id: 'g2' }], work_themes: [], work_formats: [],
  };
  const fetchImpl = stubFetch([
    (url) => (url.includes('/rest/v1/genres?') ? json(genres) : null),
    (url) => (url.includes('/rest/v1/themes?') ? json([]) : null),
    (url) => (url.includes('/rest/v1/formats?') ? json([]) : null),
    (url) => (url.includes('/rest/v1/works?') ? json([detail]) : null),
    (url) => (url.includes('/rest/v1/chapters?') ? json([]) : null),
  ]);
  const nexus = createNexus({ fetchImpl });

  const hentai = await nexus.work('adulto');
  assert.equal(hentai.nsfw, true, 'gênero Hentai marca como NSFW');
  assert.deepEqual(hentai.genres, ['Hentai']);

  const reader = normalizeReaderPayload({
    chapter: { id: 'c1', number: 1, pages: [] },
    work: { id: 'w1', slug: 'x', title: 'X', content_rating: 'EROTICA' },
    allChapters: [],
  });
  assert.equal(reader.work.nsfw, true);
  assert.equal(reader.work.contentRating, 'EROTICA');

  const safeReader = normalizeReaderPayload({
    chapter: { id: 'c1', number: 1, pages: [] },
    work: { id: 'w1', slug: 'x', title: 'X', content_rating: 'SAFE' },
    allChapters: [],
  });
  assert.equal(safeReader.work.nsfw, false);
});

/* ---------- work ---------- */

test('work por slug traz ficha completa com nomes de gênero/tema/formato e capítulos ordenados', async () => {
  const detail = {
    ...workRow({ id: 'w1', slug: 'este-monstro-quer-me-devorar' }),
    description: 'Sinopse',
    author: 'Autor',
    artist: 'Arte',
    is_licensed: false,
    official_url: null,
    scan: { id: 's1', name: 'NX Scan' },
    work_genres: [{ genre_id: 'g1' }],
    work_themes: [{ theme_id: 't1' }],
    work_formats: [{ format_id: 'f1', format: { id: 'f1', name: 'Full Color' } }],
  };
  const fetchImpl = stubFetch([
    (url) => (url.includes('/rest/v1/genres?') ? json(GENRES) : null),
    (url) => (url.includes('/rest/v1/themes?') ? json([{ id: 't1', name: 'Demônios' }]) : null),
    (url) => (url.includes('/rest/v1/formats?') ? json([{ id: 'f1', name: 'Full Color' }]) : null),
    (url) => (url.includes('/rest/v1/works?') ? json([detail]) : null),
    (url) => (url.includes('/rest/v1/chapters?')
      ? json([
        { id: 'c2', work_id: 'w1', number: 2, chapter_label: null, title: 'Dois', published_at: '2026-01-02', is_novel: false },
        { id: 'c1', work_id: 'w1', number: 1, chapter_label: 'Prólogo', title: null, published_at: '2026-01-01', is_novel: false },
      ])
      : null),
  ]);
  const nexus = createNexus({ fetchImpl });

  const out = await nexus.work('este-monstro-quer-me-devorar');
  assert.equal(out.title, 'Bleach');
  assert.equal(out.description, 'Sinopse');
  assert.equal(out.scan, 'NX Scan');
  assert.equal(out.cover, 'https://assets.nexusmangas.com/works/w1/cover_timeline/cover_1.webp');
  assert.deepEqual(out.genres, ['Ação']);
  assert.deepEqual(out.themes, ['Demônios']);
  assert.deepEqual(out.formats, ['Full Color']);
  assert.deepEqual(out.chapters.map((c) => c.id), ['c1', 'c2']);
  assert.equal(out.chapters[0].label, 'Prólogo');
  assert.equal(out.chapters[1].title, 'Dois');
  assert.equal(out.nsfw, false, 'GORE não é NSFW');

  const worksCall = fetchImpl.calls.find((call) => call.url.includes('/rest/v1/works?'));
  assert.ok(decodeURIComponent(worksCall.url).includes('slug=eq.este-monstro-quer-me-devorar'));
  assert.ok(!decodeURIComponent(worksCall.url).includes('slug=eq.este-monstro-quer-me-devorar&limit=0'));

  const chaptersCall = fetchImpl.calls.find((call) => call.url.includes('/rest/v1/chapters?'));
  assert.ok(decodeURIComponent(chaptersCall.url).includes('work_id=eq.w1'));
  assert.ok(decodeURIComponent(chaptersCall.url).includes('order=number.asc'));
});

test('work aceita UUID (filtro id=eq) e devolve null quando não existe', async () => {
  const fetchImpl = stubFetch([
    (url) => (url.includes('/rest/v1/genres?') ? json(GENRES) : null),
    (url) => (url.includes('/rest/v1/themes?') ? json([]) : null),
    (url) => (url.includes('/rest/v1/formats?') ? json([]) : null),
    (url) => {
      if (!url.includes('/rest/v1/works?')) return null;
      if (url.includes('id=eq.' + WORK_ID)) return json([workRow({ id: WORK_ID })]);
      return json([]);
    },
    (url) => (url.includes('/rest/v1/chapters?') ? json([]) : null),
  ]);
  const nexus = createNexus({ fetchImpl });

  const out = await nexus.work(WORK_ID);
  assert.equal(out.id, WORK_ID);
  assert.equal(out.chapters.length, 0);

  const missing = await nexus.work('nao-existe');
  assert.equal(missing, null);

  const invalid = await nexus.work('id!invalido');
  assert.equal(invalid, null);
});

/* ---------- chapter ---------- */

test('chapter chama read-chapter com header do leitor e normaliza páginas, vizinhos e obra', async () => {
  let body = null;
  let headers = null;
  const payload = {
    success: true,
    access: { allowed: true, reason: 'ALLOWED' },
    chapter: {
      id: 'c2', work_id: 'w1', number: 2, chapter_label: null, title: 'Dois',
      pages: ['https://assets.nexusmangas.com/works/w1/chapters/2/p_0_a.webp', 'https://assets.nexusmangas.com/works/w1/chapters/2/p_1_a.webp'],
      page_count: 2, content: null, is_novel: false, author_note: 'Obrigado', views: 10,
    },
    work: { id: 'w1', slug: 'bleach', title: 'Bleach', cover_url: 'works/w1/cover_timeline/cover_1.webp' },
    allChapters: [
      { id: 'c3', work_id: 'w1', number: 3, chapter_label: null, title: null },
      { id: 'c1', work_id: 'w1', number: 1, chapter_label: null, title: null },
      { id: 'c2', work_id: 'w1', number: 2, chapter_label: null, title: 'Dois' },
    ],
  };
  const fetchImpl = stubFetch([
    (url, init) => {
      if (!url.endsWith('/functions/v1/read-chapter')) return null;
      headers = new Headers(init.headers || {});
      body = JSON.parse(init.body);
      return json(payload);
    },
  ]);
  const nexus = createNexus({ fetchImpl });

  const out = await nexus.chapter('11111111-1111-4111-8111-111111111111');
  assert.deepEqual(body, { chapterId: '11111111-1111-4111-8111-111111111111' });
  assert.equal(headers.get('x-nexus-client'), 'reader-v4');
  assert.equal(headers.get('apikey') !== null, true);

  assert.equal(out.access.allowed, true);
  assert.equal(out.chapter.id, 'c2');
  assert.equal(out.chapter.pages.length, 2);
  assert.equal(out.chapter.authorNote, 'Obrigado');
  assert.equal(out.work.title, 'Bleach');
  assert.equal(out.work.cover, 'https://assets.nexusmangas.com/works/w1/cover_timeline/cover_1.webp');
  assert.deepEqual(out.chapters.map((c) => c.id), ['c1', 'c2', 'c3']);
  assert.equal(out.prev.id, 'c1');
  assert.equal(out.next.id, 'c3');

  const call = fetchImpl.calls[0];
  assert.equal(call.init.method, 'POST');
  assert.ok(call.url.startsWith(SUPABASE));
});

test('chapter rejeita id inválido sem chamar a rede, mapeia 404 em null e preserva bloqueio', async () => {
  let calls = 0;
  const fetchImpl = stubFetch([
    (url) => {
      calls += 1;
      if (url.endsWith('/functions/v1/read-chapter')) return json({}, 404);
      return null;
    },
  ]);
  const nexus = createNexus({ fetchImpl });
  assert.equal(await nexus.chapter('bleach'), null);
  assert.equal(calls, 0);

  const missing = await nexus.chapter('33333333-3333-4333-8333-333333333333');
  assert.equal(missing, null);
  assert.equal(calls, 1);

  const denied = normalizeReaderPayload({
    access: { allowed: false, reason: 'LOCKED' },
    chapter: { id: 'c1', number: 1, pages: [] },
    work: { id: 'w1', slug: 's', title: 'T' },
    allChapters: [{ id: 'c1', number: 1 }],
  });
  assert.equal(denied.access.allowed, false);
  assert.equal(denied.access.reason, 'LOCKED');
  assert.equal(denied.prev, null);
  assert.equal(denied.next, null);
});
