import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ML_NSFW_GENRES,
  ML_PREFIX,
  createMangaLivre,
  decodeEntities,
  genreLabel,
  genreSlug,
  isMlRef,
  isNsfwGenres,
  parseChapterPage,
  parseChapterText,
  parseWorkPage,
  safeChapterId,
  safeWorkRef,
  stripMlPrefix,
  stripTags,
  mlPrefix,
} from '../shared/mangalivre-core.js';

const SITE = 'https://mangalivre.blog';

function jsonResponse(payload, status = 200, headers = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

function stubFetch(handlers) {
  const calls = [];
  const fn = async (url, init = {}) => {
    const href = String(url);
    calls.push({ url: href, headers: new Headers(init.headers || {}) });
    for (const handler of handlers) {
      const res = handler(href, init);
      if (res) return res;
    }
    return new Response('nao encontrado', { status: 404 });
  };
  fn.calls = calls;
  return fn;
}

const WORK_HTML = `<!DOCTYPE html><html><body>
<div class="manga-info">
  <h1 class="manga-title">
    <div class="manga-language-flag"><img src="br.png" alt="br"></div>
    Blue Lock
  </h1>
  <img src="https://mangalivre.blog/wp-content/uploads/2026/10/cover.jpg" class="manga-cover-image" alt="Blue Lock">
  <div class="manga-synopsis"><h3>Sinopse</h3>
    <div class="synopsis-content"><p>Sinopse de <strong>teste</strong>.</p></div>
  </div>
  <span class="manga-tag">Ação</span>
  <span class="manga-tag">Shounen</span>
  <span class="manga-tag">104</span>
  <div class="manga-meta-item">
    <span class="meta-label">Status:</span>
    <span class="meta-value">Em Andamento</span>
  </div>
  <ul class="chapters-list">
    <li class="chapter-item">
      <a href="https://mangalivre.blog/capitulo/blue-lock-capitulo-2/" class="chapter-link">
        <span class="chapter-number"> Capítulo 2: Dois </span>
      </a>
      <span class="chapter-date">há 2 dias</span>
    </li>
    <li class="chapter-item">
      <a href="https://mangalivre.blog/capitulo/blue-lock-capitulo-1/" class="chapter-link">
        <span class="chapter-number"> Capítulo 1 </span>
      </a>
      <span class="chapter-date">há 1 semana</span>
    </li>
  </ul>
  <div data-manga-id="581977"></div>
</div>
</body></html>`;

const CHAPTER_HTML = `<!DOCTYPE html><html><body>
<div class="chapter-header">
  <h1 class="manga-title">
    <a href="https://mangalivre.blog/manga/blue-lock/">
      <div class="manga-language-flag"><img src="br.png" alt="br"></div>
      Blue Lock
    </a> / Capítulo 2
  </h1>
  <div class="chapter-views"><span> 1.234 visualizações </span></div>
</div>
<h1 class="site-title">MangaLivre</h1>
<div class="chapter-images">
  <div class="chapter-image-container" id="page-1" data-page="1">
    <img src="https://mangalivre.blog/wp-content/uploads/2026/12/1.webp" alt="Página 1" class="chapter-image" loading="lazy">
  </div>
  <div class="chapter-image-container" id="page-2" data-page="2">
    <img src="data:image/gif;base64,R0lGOD" data-src="https://cdn.example/2.webp" alt="Página 2" class="chapter-image">
  </div>
</div>
<div class="reader-sidebar__popup-list">
  <a href="https://mangalivre.blog/capitulo/blue-lock-capitulo-1/" class="reader-sidebar__popup-item"> Capítulo 1 </a>
  <a href="https://mangalivre.blog/capitulo/blue-lock-capitulo-2/" class="reader-sidebar__popup-item is-current" aria-current="page"> Capítulo 2: Dois </a>
</div>
<script>
  var NAV = {"prev":"https:\\/\\/mangalivre.blog\\/capitulo\\/blue-lock-capitulo-1\\/","next":"https:\\/\\/mangalivre.blog\\/capitulo\\/blue-lock-capitulo-3\\/"};
</script>
<div data-post-id="603104"></div>
</body></html>`;

/* ---------- helpers puros ---------- */

test('helpers de texto: entidades HTML, tags e normalização', () => {
  assert.equal(decodeEntities('Blue Lock &#8211; Cap&iacute;tulo 2'), 'Blue Lock – Capítulo 2');
  assert.equal(decodeEntities('A &amp; B, &#x41;'), 'A & B, A');
  assert.equal(stripTags('<p>Oi <strong>mundo</strong></p>'), 'Oi mundo');
  assert.equal(genreSlug('Ação'), 'acao');
  assert.equal(genreSlug('Slice of Life'), 'slice-of-life');
  assert.equal(genreSlug('  Pós-Apocalíptico '), 'pos-apocaliptico');
  assert.equal(genreLabel('acao'), 'Ação');
  assert.equal(genreLabel('slice-of-life'), 'Slice of Life');
  assert.equal(genreLabel('tag-nova'), 'Tag Nova');
  assert.equal(isNsfwGenres(['Ação', 'Loli']), true);
  assert.equal(isNsfwGenres(['Ação', 'Shounen']), false);
  assert.equal(ML_NSFW_GENRES.includes('hentai'), true);
});

test('parseChapterText lê número e título de "Capítulo N: Título"', () => {
  assert.deepEqual(parseChapterText('Capítulo 177: Nível'), { number: 177, title: 'Nível' });
  assert.deepEqual(parseChapterText('Capítulo 370.1'), { number: 370.1, title: '' });
  assert.deepEqual(parseChapterText('Capítulo 2: Capítulo 2'), { number: 2, title: '' });
  assert.deepEqual(parseChapterText('gachiakuta-capitulo-12'), { number: 12, title: '' });
  assert.deepEqual(parseChapterText('Capítulo 370.2: Final'), { number: 370.2, title: 'Final' });
});

test('prefixo ml: separa os ids do Manga Livre dos ids do Nexus', () => {
  assert.equal(mlPrefix('blue-lock'), 'ml:blue-lock');
  assert.equal(ML_PREFIX, 'ml:');
  assert.equal(isMlRef('ml:blue-lock'), true);
  assert.equal(isMlRef('581977'), false);
  assert.equal(stripMlPrefix('ml:blue-lock'), 'blue-lock');
  assert.equal(stripMlPrefix('blue-lock'), 'blue-lock');
  assert.equal(safeWorkRef('blue-lock'), true);
  assert.equal(safeWorkRef('ml:blue-lock'), true);
  assert.equal(safeWorkRef('id!invalido'), false);
  assert.equal(safeWorkRef('ml:../etc'), false);
  assert.equal(safeChapterId('blue-lock-capitulo-2'), true);
  assert.equal(safeChapterId('ml:capitulo-%f0%9f%92%94'), true);
  assert.equal(safeChapterId(''), false);
});

/* ---------- parsers de HTML ---------- */

test('parseWorkPage extrai ficha, status, gêneros e capítulos ordenados', () => {
  const work = parseWorkPage(WORK_HTML, 'blue-lock');
  assert.equal(work.id, 'ml:581977');
  assert.equal(work.slug, 'ml:blue-lock');
  assert.equal(work.host, 'mangalivre');
  assert.equal(work.title, 'Blue Lock');
  assert.equal(work.description, 'Sinopse de teste .');
  assert.equal(work.cover, `${SITE}/wp-content/uploads/2026/10/cover.jpg`);
  assert.equal(work.status, 'RELEASING');
  assert.equal(work.type, 'MANGA');
  assert.equal(work.nsfw, false);
  assert.deepEqual(work.genres, ['Ação', 'Shounen']);
  assert.equal(work.chapters.length, 2);
  assert.deepEqual(work.chapters[0], {
    id: 'ml:blue-lock-capitulo-1',
    number: 1,
    label: '',
    title: 'há 1 semana',
    publishedAt: null,
    isNovel: false,
    slug: 'blue-lock-capitulo-1',
  });
  assert.equal(work.chapters[1].number, 2);
  assert.equal(work.chapters[1].title, 'Dois');
});

test('parseWorkPage marca NSFW por tag adulta e usa capa padrão quando falta', () => {
  const html = WORK_HTML
    .replace('<span class="manga-tag">Shounen</span>', '<span class="manga-tag">Loli</span>')
    .replace(/<img src="https:\/\/mangalivre\.blog\/wp-content\/uploads\/2026\/10\/cover\.jpg"[^>]*>/, '');
  const work = parseWorkPage(html, 'teste');
  assert.equal(work.nsfw, true);
  assert.equal(work.cover, 'https://mangalivre.blog/wp-content/themes/search_visible_fix/assets/images/no-cover.jpg');
});

test('parseChapterPage extrai páginas, número, lista, vizinhos e views', () => {
  const parsed = parseChapterPage(CHAPTER_HTML, 'blue-lock-capitulo-2');
  assert.deepEqual(parsed.chapter.pages, [
    'https://mangalivre.blog/wp-content/uploads/2026/12/1.webp',
    'https://cdn.example/2.webp',
  ]);
  assert.equal(parsed.chapter.id, 'ml:blue-lock-capitulo-2');
  assert.equal(parsed.chapter.number, 2);
  assert.equal(parsed.chapter.title, 'Dois');
  assert.equal(parsed.chapter.pageCount, 2);
  assert.equal(parsed.chapter.views, 1234);
  assert.equal(parsed.workSlug, 'blue-lock');
  assert.equal(parsed.workTitle, 'Blue Lock');
  assert.equal(parsed.chapters.length, 2);
  assert.equal(parsed.chapters[0].id, 'ml:blue-lock-capitulo-1');
  assert.equal(parsed.chapters[1].number, 2);
  assert.equal(parsed.chapters[1].title, 'Dois');
  assert.equal(parsed.prev.id, 'ml:blue-lock-capitulo-1');
  assert.equal(parsed.next.id, 'ml:blue-lock-capitulo-3');
  assert.equal(parsed.next.number, 3);
});

/* ---------- provedor ---------- */

function catalogHandler(rows = null) {
  const defaultRows = [
    {
      id: 1, slug: 'blue-lock', date: '2026-10-07T12:25:59', featured_media: 11,
      title: { rendered: 'Blue Lock' },
      class_list: ['post-1', 'genre-104', 'genre-acao', 'genre-shounen', 'genre-104'],
    },
    {
      id: 2, slug: 'loli-succubus', date: '2026-12-01T10:00:00', featured_media: 0,
      title: { rendered: 'Loli Succubus &#8211; Yuri' },
      class_list: ['post-2', 'genre-hentai', 'genre-loli'],
    },
    {
      id: 3, slug: 'arte-da-espada', date: '2025-01-01T08:00:00', featured_media: 13,
      title: { rendered: 'Arte da Espada' },
      class_list: ['post-3', 'genre-acao', 'genre-drama'],
    },
  ];
  return (url) => {
    if (!url.startsWith(`${SITE}/wp-json/wp/v2/manga?per_page=100&page=1`)) return null;
    return jsonResponse(rows || defaultRows, 200, { 'x-wp-totalpages': '1', 'x-wp-total': '3' });
  };
}

function mediaHandler() {
  return (url) => {
    if (!url.startsWith(`${SITE}/wp-json/wp/v2/media?`)) return null;
    return jsonResponse([
      { id: 11, source_url: 'https://mangalivre.blog/wp-content/uploads/cover-blue.webp' },
      { id: 13, source_url: '/wp-content/uploads/cover-espada.webp' },
    ]);
  };
}

test('list normaliza catálogo, capas, prefixos e filtros', async () => {
  const fetchImpl = stubFetch([catalogHandler(), mediaHandler()]);
  const ml = createMangaLivre({ fetchImpl });

  const all = await ml.list({});
  assert.equal(all.host, 'mangalivre');
  assert.equal(all.total, 3);
  assert.equal(all.pages, 1);
  assert.equal(all.results.length, 3);
  assert.deepEqual(all.genres.slice(0, 2), ['Ação', 'Drama']);

  const first = all.results.find((card) => card.slug === 'ml:blue-lock');
  assert.equal(first.id, 'ml:1');
  assert.equal(first.title, 'Blue Lock');
  assert.equal(first.type, 'MANGA');
  assert.equal(first.cover, 'https://mangalivre.blog/wp-content/uploads/cover-blue.webp');
  assert.equal(first.nsfw, false);
  assert.equal(first.host, 'mangalivre');

  const loli = all.results.find((card) => card.slug === 'ml:loli-succubus');
  assert.equal(loli.title, 'Loli Succubus – Yuri');
  assert.equal(loli.nsfw, true);
  assert.equal(loli.cover, 'https://mangalivre.blog/wp-content/themes/search_visible_fix/assets/images/no-cover.jpg');

  const espada = all.results.find((card) => card.slug === 'ml:arte-da-espada');
  assert.equal(espada.cover, 'https://mangalivre.blog/wp-content/uploads/cover-espada.webp');

  // nsfw=0 esconde a obra adulta
  const sfw = await ml.list({ nsfw: '0' });
  assert.equal(sfw.total, 2);
  assert.equal(sfw.results.some((card) => card.nsfw), false);
  assert.equal(sfw.nsfw, false);

  // gênero por nome (com acento) resolve para o slug
  const acao = await ml.list({ genre: 'Ação', nsfw: false });
  assert.equal(acao.total, 2);
  assert.equal(acao.results.every((card) => card.slug !== 'ml:loli-succubus'), true);
  assert.equal(acao.genre, 'acao');

  // busca por título (sem acento, em minúsculas)
  const busca = await ml.list({ q: 'espada' });
  assert.equal(busca.total, 1);
  assert.equal(busca.results[0].slug, 'ml:arte-da-espada');

  // ordenação por título
  const titulo = await ml.list({ sort: 'title' });
  assert.deepEqual(titulo.results.map((card) => card.title), ['Arte da Espada', 'Blue Lock', 'Loli Succubus – Yuri']);

  // tipo não-MANGA não existe no Manga Livre
  const manhwa = await ml.list({ type: 'MANHWA' });
  assert.equal(manhwa.total, 0);
  assert.equal(manhwa.pages, 0);
  assert.deepEqual(manhwa.results, []);

  // gênero desconhecido
  const nada = await ml.list({ genre: 'Inexistente' });
  assert.equal(nada.total, 0);
});

test('list pagina o catálogo filtrado com total exato', async () => {
  const rows = Array.from({ length: 65 }, (_, index) => ({
    id: index + 1,
    slug: `obra-${index + 1}`,
    date: `2026-01-${String((index % 28) + 1).padStart(2, '0')}T00:00:00`,
    featured_media: 0,
    title: { rendered: `Obra ${index + 1}` },
    class_list: ['manga', 'genre-acao'],
  }));
  const fetchImpl = stubFetch([catalogHandler(rows), mediaHandler()]);
  const ml = createMangaLivre({ fetchImpl, pageSize: 30 });

  const page3 = await ml.list({ page: 3 });
  assert.equal(page3.total, 65);
  assert.equal(page3.pages, 3);
  assert.equal(page3.page, 3);
  assert.equal(page3.results.length, 5);
});

test('work busca a página da obra e devolve ficha + capítulos com prefixo', async () => {
  const fetchImpl = stubFetch([
    (url) => (url === `${SITE}/manga/blue-lock/`
      ? new Response(WORK_HTML, { status: 200, headers: { 'Content-Type': 'text/html' } })
      : null),
  ]);
  const ml = createMangaLivre({ fetchImpl });

  const work = await ml.work('blue-lock');
  assert.equal(work.id, 'ml:581977');
  assert.equal(work.slug, 'ml:blue-lock');
  assert.equal(work.title, 'Blue Lock');
  assert.equal(work.status, 'RELEASING');
  assert.equal(work.chapters.length, 2);
  assert.equal(work.chapters[0].id, 'ml:blue-lock-capitulo-1');
  assert.equal(fetchImpl.calls.length, 1);
  assert.match(fetchImpl.calls[0].headers.get('user-agent'), /Mozilla/);

  // aceita ref com prefixo e confirma cache
  const cached = await ml.work('ml:blue-lock');
  assert.equal(cached.id, work.id);
  assert.equal(fetchImpl.calls.length, 1);

  // 404 -> null
  assert.equal(await ml.work('nao-existe'), null);
});

test('chapter extrai páginas e vizinhos e completa a obra pela REST', async () => {
  const fetchImpl = stubFetch([
    (url) => (url === `${SITE}/capitulo/blue-lock-capitulo-2/`
      ? new Response(CHAPTER_HTML, { status: 200, headers: { 'Content-Type': 'text/html' } })
      : null),
    (url) => (url.startsWith(`${SITE}/wp-json/wp/v2/manga?slug=blue-lock`)
      ? jsonResponse([{
        id: 581977,
        slug: 'blue-lock',
        title: { rendered: 'Blue Lock' },
        featured_media: 11,
        class_list: ['manga', 'genre-acao'],
      }])
      : null),
    mediaHandler(),
  ]);
  const ml = createMangaLivre({ fetchImpl });

  const out = await ml.chapter('ml:blue-lock-capitulo-2');
  assert.equal(out.host, 'mangalivre');
  assert.equal(out.access.allowed, true);
  assert.equal(out.chapter.id, 'ml:blue-lock-capitulo-2');
  assert.equal(out.chapter.number, 2);
  assert.equal(out.chapter.pages.length, 2);
  assert.equal(out.work.id, 'ml:581977');
  assert.equal(out.work.slug, 'ml:blue-lock');
  assert.equal(out.work.title, 'Blue Lock');
  assert.equal(out.work.cover, 'https://mangalivre.blog/wp-content/uploads/cover-blue.webp');
  assert.equal(out.work.nsfw, false);
  assert.equal(out.chapters.length, 2);
  assert.equal(out.prev.id, 'ml:blue-lock-capitulo-1');
  assert.equal(out.next.id, 'ml:blue-lock-capitulo-3');

  // 404 -> null
  assert.equal(await ml.chapter('nao-existe'), null);
});
