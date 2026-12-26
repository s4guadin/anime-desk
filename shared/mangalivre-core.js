/**
 * Núcleo do host Manga Livre (mangalivre.blog), compartilhado entre o servidor
 * Node (src/mangalivre.js) e o Cloudflare Worker (worker/worker.js).
 *
 * O site é WordPress. O catálogo sai da REST API pública:
 *
 *   GET {site}/wp-json/wp/v2/manga?per_page=100&page=N   obras (campos públicos)
 *   GET {site}/wp-json/wp/v2/media?include=...           capas (featured_media)
 *   GET {site}/manga/{slug}/                             ficha: sinopse, status,
 *                                                        tags e lista de capítulos
 *   GET {site}/capitulo/{slug}/                          leitor: páginas (.chapter-image),
 *                                                        lista de capítulos e NAV
 *
 * Os ids que saem daqui levam o prefixo `ml:` (obra: `ml:<id>`,
 * slug: `ml:<slug>`, capítulo: `ml:<slug-do-capitulo>`) para o roteador
 * separar dos ids do Nexus sem consultar o host.
 */

import { allowNsfwParam } from './nexus-core.js';

export const MANGALIVRE_SITE = 'https://mangalivre.blog';
export const MANGALIVRE_HOST = 'mangalivre';
export const MANGALIVRE_TTL_MS = 5 * 60 * 1000;
export const MANGALIVRE_MAX_ENTRIES = 200;
export const MANGALIVRE_PAGE_SIZE = 30;
export const MANGALIVRE_CATALOG_PER_PAGE = 100;
export const MANGALIVRE_GENRE_LIMIT = 50;
export const MANGALIVRE_NO_COVER =
  'https://mangalivre.blog/wp-content/themes/search_visible_fix/assets/images/no-cover.jpg';

/** Prefixo de todos os ids do Manga Livre. */
export const ML_PREFIX = 'ml:';

/** Gêneros (slug) tratados como conteúdo adulto, no mesmo spirit do Nexus. */
export const ML_NSFW_GENRES = [
  'hentai',
  'adulto',
  'loli',
  'pornhwa',
  'sexual-violence',
  'erotico',
  'erotica',
  'pornografico',
];

const SAFE_REF = /^[A-Za-z0-9][A-Za-z0-9._~%-]{0,220}$/;
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const HTML_ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  hellip: '…', ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’',
  ldquo: '“', rdquo: '”', laquo: '«', raquo: '»', middot: '·',
  aacute: 'á', agrave: 'à', acirc: 'â', atilde: 'ã', auml: 'ä',
  eacute: 'é', egrave: 'è', ecirc: 'ê', euml: 'ë',
  iacute: 'í', igrave: 'ì', icirc: 'î', iuml: 'ï',
  oacute: 'ó', ograve: 'ò', ocirc: 'ô', otilde: 'õ', ouml: 'ö',
  uacute: 'ú', ugrave: 'ù', ucirc: 'û', uuml: 'ü',
  ccedil: 'ç', ntilde: 'ñ',
};

/** Decodifica entidades HTML comuns e numéricas. */
export function decodeEntities(value) {
  return String(value ?? '').replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (match, entity) => {
    const lower = entity.toLowerCase();
    if (lower.startsWith('#x')) {
      const code = Number.parseInt(lower.slice(2), 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    }
    if (lower.startsWith('#')) {
      const code = Number.parseInt(lower.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    }
    return Object.hasOwn(HTML_ENTITIES, lower) ? HTML_ENTITIES[lower] : match;
  });
}

/** Remove tags, decodifica entidades e normaliza espaços. */
export function stripTags(value) {
  return decodeEntities(String(value ?? '').replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

/** Texto para comparação: sem acentos, minúsculo. */
export function normalizeText(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

/** Nome de gênero ("Ação", "Slice of Life") ou slug -> slug do site ("acao", "slice-of-life"). */
export function genreSlug(value) {
  return normalizeText(value)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

const GENRE_LABELS = {
  acao: 'Ação',
  comedia: 'Comédia',
  'artes-marciais': 'Artes Marciais',
  'slice-of-life': 'Slice of Life',
  'vida-escolar': 'Vida Escolar',
  'school-life': 'School Life',
  'ficcao-cientifica': 'Ficção Científica',
  'sci-fi': 'Sci-Fi',
  psicologico: 'Psicológico',
  psicologicos: 'Psicológicos',
  reencarnacao: 'Reencarnação',
  regressao: 'Regressão',
  demonios: 'Demônios',
  historico: 'Histórico',
  misterio: 'Mistério',
  tragedia: 'Tragédia',
  sobrenatural: 'Sobrenatural',
  esportes: 'Esportes',
  esporte: 'Esporte',
  maldicao: 'Maldição',
  traicao: 'Traição',
  familia: 'Família',
  vinganca: 'Vingança',
  'viagem-no-tempo': 'Viagem no Tempo',
  'pos-apocaliptico': 'Pós-Apocalíptico',
  evolucao: 'Evolução',
  construcao: 'Construção',
  apocalipse: 'Apocalipse',
  dragoes: 'Dragões',
  'super-poderes': 'Super Poderes',
  sobrevivencia: 'Sobrevivência',
  'tela-de-sistema': 'Tela de Sistema',
  estrategia: 'Estratégia',
  'realidade-virtual': 'Realidade Virtual',
  vilao: 'Vilão',
  terror: 'Terror',
  premiado: 'Premiado',
  'full-color': 'Full Color',
  'long-strip': 'Long Strip',
  'web-comic': 'Web Comic',
  'girls-love': 'Girls\' Love',
  'boys-love': 'Boys\' Love',
  'peak-arte': 'Peak Arte',
  'award-winning': 'Award Winning',
  'martial-arts': 'Martial Arts',
  'time-travel': 'Time Travel',
};

/** Slug -> rótulo de exibição no seletor de gêneros. */
export function genreLabel(slug) {
  const key = genreSlug(slug);
  if (!key) return '';
  if (Object.hasOwn(GENRE_LABELS, key)) return GENRE_LABELS[key];
  return key
    .split('-')
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

/** Ids do Manga Livre sempre levam o prefixo `ml:`. */
export function mlPrefix(value) {
  return `${ML_PREFIX}${value}`;
}

export function isMlRef(value) {
  return String(value || '').startsWith(ML_PREFIX);
}

/** Tira o prefixo `ml:` se vier junto. */
export function stripMlPrefix(value) {
  const raw = String(value ?? '').trim();
  return raw.startsWith(ML_PREFIX) ? raw.slice(ML_PREFIX.length) : raw;
}

export function safeWorkRef(value) {
  return SAFE_REF.test(stripMlPrefix(value));
}

export function safeChapterId(value) {
  return SAFE_REF.test(stripMlPrefix(value));
}

/** "Capítulo 177: Nível" -> { number: 177, title: "Nível" } */
export function parseChapterText(text) {
  const clean = stripTags(text);
  const match = clean.match(/cap[ií]tulo\s+([0-9]+(?:[.,][0-9]+)?)/i);
  if (match) {
    const number = Number(match[1].replace(',', '.'));
    let title = clean.slice(match.index + match[0].length).replace(/^\s*[:\-–—]\s*/, '').trim();
    if (/^cap[ií]tulo\s+[0-9]+(?:[.,][0-9]+)?$/i.test(title)) title = '';
    return { number: Number.isFinite(number) ? number : 0, title };
  }
  const fromSlug = String(clean).match(/capitulo-(\d+)(?:-(\d+))?/i);
  if (fromSlug) {
    const number = Number(fromSlug[2] ? `${fromSlug[1]}.${fromSlug[2]}` : fromSlug[1]);
    return { number: Number.isFinite(number) ? number : 0, title: '' };
  }
  return { number: 0, title: '' };
}

const STATUS_LABELS = {
  'em andamento': 'RELEASING',
  andamento: 'RELEASING',
  lancamento: 'RELEASING',
  concluido: 'COMPLETED',
  completo: 'COMPLETED',
  hiato: 'HIATUS',
  cancelado: 'CANCELLED',
};

function statusFromText(value) {
  const key = normalizeText(stripTags(value)).trim();
  if (!key) return '';
  if (Object.hasOwn(STATUS_LABELS, key)) return STATUS_LABELS[key];
  if (key.includes('andamento') || key.includes('lancamento')) return 'RELEASING';
  if (key.includes('conclu') || key.includes('complet')) return 'COMPLETED';
  if (key.includes('hiato')) return 'HIATUS';
  if (key.includes('cancel')) return 'CANCELLED';
  return '';
}

function attr(tag, name) {
  const match = tag.match(new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i'));
  return match ? decodeEntities(match[2] ?? match[3] ?? '') : '';
}

function absoluteUrl(value, site) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  if (/^https?:\/\//i.test(raw)) return raw;
  if (raw.startsWith('//')) return `https:${raw}`;
  if (raw.startsWith('/')) return `${site}${raw}`;
  return `${site}/${raw}`;
}

export function isNsfwGenres(genres) {
  return (Array.isArray(genres) ? genres : [])
    .map((name) => genreSlug(name))
    .some((slug) => ML_NSFW_GENRES.includes(slug));
}

/* ---------- parsers de HTML ---------- */

/** Página da obra (/manga/<slug>/) -> ficha normalizada (sem cache). */
export function parseWorkPage(html, slug, site = MANGALIVRE_SITE) {
  const text = String(html || '');

  let id = '';
  const mangaId = text.match(/data-manga-id\s*=\s*"(\d+)"/i) || text.match(/postid-(\d+)/i);
  if (mangaId) id = mangaId[1];

  const h1 = text.match(/<h1[^>]*class="[^"]*manga-title[^"]*"[^>]*>([\s\S]*?)<\/h1>/i);
  const title = h1 ? stripTags(h1[1]) : '';

  const coverTag = text.match(/<img[^>]*class="[^"]*manga-cover-image[^"]*"[^>]*>/i)
    || text.match(/<img[^>]*class="[^"]*manga-cover[^"]*"[^>]*>/i);
  const coverRaw = coverTag ? attr(coverTag[0], 'src') : '';
  const cover = coverRaw ? absoluteUrl(coverRaw, site) : '';

  const synopsis = text.match(/<div[^>]*class="[^"]*synopsis-content[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
  const description = synopsis ? stripTags(synopsis[1]) : '';

  const statusMatch = text.match(
    /<span[^>]*class="[^"]*meta-label[^"]*"[^>]*>\s*Status:?\s*<\/span>\s*<span[^>]*class="[^"]*meta-value[^"]*"[^>]*>([\s\S]*?)<\/span>/i,
  );
  const status = statusMatch ? statusFromText(statusMatch[1]) : '';

  const genres = [];
  for (const match of text.matchAll(/<span[^>]*class="[^"]*manga-tag[^"]*"[^>]*>([\s\S]*?)<\/span>/gi)) {
    const name = stripTags(match[1]);
    if (!name || /^\d+$/.test(name)) continue;
    if (!genres.includes(name)) genres.push(name);
  }

  const chapters = [];
  const seen = new Set();
  const chapterItems = /<li[^>]*class="[^"]*\bchapter-item\b[^"]*"[^>]*>/gi;
  for (const item of text.matchAll(chapterItems)) {
    const start = item.index + item[0].length;
    const end = text.indexOf('</li>', start);
    if (end < 0) continue;
    const li = text.slice(start, end);
    const link = li.match(
      /<a[^>]*href="([^"]*\/capitulo\/([^"/]+)\/)"[^>]*class="[^"]*chapter-link[^"]*"[^>]*>([\s\S]*?)<\/a>/i,
    ) || li.match(
      /<a[^>]*class="[^"]*chapter-link[^"]*"[^>]*href="([^"]*\/capitulo\/([^"/]+)\/)"[^>]*>([\s\S]*?)<\/a>/i,
    );
    if (!link) continue;
    const chapterSlug = link[2];
    if (!chapterSlug || seen.has(chapterSlug)) continue;
    seen.add(chapterSlug);
    const parsed = parseChapterText(link[3]);
    const dateMatch = li.match(/<span[^>]*class="[^"]*chapter-date[^"]*"[^>]*>([\s\S]*?)<\/span>/i);
    const dateText = dateMatch ? stripTags(dateMatch[1]) : '';
    chapters.push({
      id: mlPrefix(chapterSlug),
      number: parsed.number,
      label: '',
      title: parsed.title || dateText,
      publishedAt: null,
      isNovel: false,
      slug: chapterSlug,
    });
  }
  chapters.sort((a, b) => (a.number - b.number) || String(a.id).localeCompare(String(b.id)));

  return {
    id: id ? mlPrefix(id) : mlPrefix(slug),
    slug: mlPrefix(slug),
    host: MANGALIVRE_HOST,
    title,
    altTitle: '',
    description,
    cover: cover || MANGALIVRE_NO_COVER,
    year: null,
    status,
    type: 'MANGA',
    demographic: '',
    contentRating: '',
    nsfw: isNsfwGenres(genres),
    author: '',
    artist: '',
    rating: 0,
    ratingCount: 0,
    licensed: false,
    officialUrl: '',
    scan: '',
    genres,
    themes: [],
    formats: [],
    chapters,
  };
}

function chapterFromAnchor(href, inner) {
  const slugMatch = String(href || '').match(/\/capitulo\/([^"/]+)\/?$/i);
  if (!slugMatch) return null;
  const slug = slugMatch[1];
  const parsed = parseChapterText(inner);
  return {
    id: mlPrefix(slug),
    number: parsed.number,
    label: '',
    title: parsed.title,
    publishedAt: null,
    isNovel: false,
    slug,
  };
}

/** Página do capítulo (/capitulo/<slug>/) -> dados da leitura (sem work completo). */
export function parseChapterPage(html, slug, site = MANGALIVRE_SITE) {
  const text = String(html || '');

  const pages = [];
  for (const match of text.matchAll(/<img\b[^>]*>/gi)) {
    const tag = match[0];
    if (!/class\s*=\s*"[^"]*\bchapter-image\b[^"]*"/i.test(tag)
      && !/class\s*=\s*'[^']*\bchapter-image\b[^']*'/i.test(tag)) continue;
    const raw = attr(tag, 'data-src') || attr(tag, 'src');
    if (!raw || /^data:/i.test(raw)) continue;
    const url = absoluteUrl(raw, site);
    if (/^https?:\/\//i.test(url)) pages.push(url);
  }

  const h1 = text.match(/<h1[^>]*class="[^"]*manga-title[^"]*"[^>]*>([\s\S]*?)<\/h1>/i);
  let workSlug = '';
  let workTitle = '';
  let chapterNumber = 0;
  let chapterTitle = '';
  if (h1) {
    const anchor = h1[1].match(/<a[^>]*href="([^"]*\/manga\/([^"/]+)\/)"[^>]*>([\s\S]*?)<\/a>/i);
    if (anchor) {
      workSlug = anchor[2];
      workTitle = stripTags(anchor[3]);
    }
    const parsed = parseChapterText(stripTags(h1[1]));
    chapterNumber = parsed.number;
    chapterTitle = parsed.title;
  }

  const chapters = [];
  const seen = new Set();
  for (const match of text.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    if (!/reader-sidebar__popup-item/.test(match[1])) continue;
    const href = attr(match[1], 'href');
    const entry = chapterFromAnchor(href, match[2]);
    if (!entry || seen.has(entry.slug)) continue;
    seen.add(entry.slug);
    chapters.push(entry);
  }
  if (slug && !seen.has(slug)) {
    chapters.push({
      id: mlPrefix(slug),
      number: chapterNumber,
      label: '',
      title: chapterTitle,
      publishedAt: null,
      isNovel: false,
      slug,
    });
  }
  chapters.sort((a, b) => (a.number - b.number) || String(a.id).localeCompare(String(b.id)));

  let prevSlug = '';
  let nextSlug = '';
  const nav = text.match(/var\s+NAV\s*=\s*(\{[\s\S]*?\})\s*;/);
  if (nav) {
    try {
      const parsed = JSON.parse(nav[1]);
      const slugFrom = (url) => {
        const m = String(url || '').match(/\/capitulo\/([^"/]+)\/?$/i);
        return m ? m[1] : '';
      };
      prevSlug = slugFrom(parsed.prev);
      nextSlug = slugFrom(parsed.next);
    } catch {
      /* NAV inválido: fica sem vizinhos */
    }
  }

  const byId = new Map(chapters.map((entry) => [entry.id, entry]));
  const neighbor = (chapterSlug) => {
    if (!chapterSlug) return null;
    const id = mlPrefix(chapterSlug);
    if (byId.has(id)) return byId.get(id);
    const parsed = parseChapterText(chapterSlug);
    return {
      id,
      number: parsed.number,
      label: '',
      title: parsed.title,
      publishedAt: null,
      isNovel: false,
    };
  };

  const current = slug ? byId.get(mlPrefix(slug)) : null;
  const viewsMatch = text.match(/<span>\s*([\d.]+)\s*visualiza/i);
  const views = viewsMatch ? Number(viewsMatch[1].replace(/\./g, '')) || 0 : 0;
  const postId = text.match(/data-post-id\s*=\s*"(\d+)"/i);

  return {
    chapter: {
      id: mlPrefix(slug),
      number: current?.number || chapterNumber,
      label: '',
      title: current?.title || chapterTitle,
      pages,
      isNovel: false,
      content: '',
      authorNote: '',
      pageCount: pages.length,
      views,
      wpId: postId ? postId[1] : '',
    },
    workSlug,
    workTitle,
    chapters,
    prev: neighbor(prevSlug),
    next: neighbor(nextSlug),
  };
}

/* ---------- provedor ---------- */

/**
 * Cria o provedor Manga Livre com o próprio cache. `fetchImpl` existe para testes.
 */
export function createMangaLivre({
  site = MANGALIVRE_SITE,
  ttl = MANGALIVRE_TTL_MS,
  maxEntries = MANGALIVRE_MAX_ENTRIES,
  pageSize = MANGALIVRE_PAGE_SIZE,
  catalogPerPage = MANGALIVRE_CATALOG_PER_PAGE,
  genreLimit = MANGALIVRE_GENRE_LIMIT,
  fetchImpl,
} = {}) {
  const SITE = String(site || MANGALIVRE_SITE).trim().replace(/\/+$/, '') || MANGALIVRE_SITE;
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

  async function request(url, { accept = 'application/json', retry = 1 } = {}) {
    let lastErr;
    for (let attempt = 0; attempt <= retry; attempt += 1) {
      try {
        return await doFetch(url, {
          headers: { 'user-agent': UA, accept },
          signal: AbortSignal.timeout(15_000),
        });
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr;
  }

  async function fetchPage(pathname) {
    const res = await request(`${SITE}${pathname}`, { accept: 'text/html' });
    if (res.status === 404) return null;
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`mangalivre respondeu HTTP ${res.status}${body ? `: ${body.slice(0, 120)}` : ''}`);
    }
    return res.text();
  }

  /* ----- capas (featured_media -> source_url) ----- */

  async function covers(ids) {
    const wanted = [...new Set((ids || []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
    const out = new Map();
    if (!wanted.length) return out;

    const missing = [];
    for (const id of wanted) {
      const hit = cached(`media|${id}`);
      if (hit) out.set(id, hit);
      else missing.push(id);
    }
    if (!missing.length) return out;

    const params = new URLSearchParams({
      include: missing.join(','),
      per_page: '100',
      _fields: 'id,source_url',
    });
    const res = await request(`${SITE}/wp-json/wp/v2/media?${params}`);
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`mangalivre respondeu HTTP ${res.status}${body ? `: ${body.slice(0, 120)}` : ''}`);
    }
    const rows = await res.json().catch(() => []);
    for (const row of Array.isArray(rows) ? rows : []) {
      const url = absoluteUrl(row.source_url || '', SITE) || MANGALIVRE_NO_COVER;
      remember(`media|${row.id}`, url);
      out.set(Number(row.id), url);
    }
    for (const id of missing) {
      if (!out.has(id)) {
        remember(`media|${id}`, MANGALIVRE_NO_COVER);
        out.set(id, MANGALIVRE_NO_COVER);
      }
    }
    return out;
  }

  /* ----- catálogo completo (poucas páginas de 100) ----- */

  async function catalog() {
    const key = 'catalog';
    const hit = cached(key);
    if (hit) return hit;

    const fields = 'id,slug,title,featured_media,class_list,date';
    const firstUrl = `${SITE}/wp-json/wp/v2/manga?per_page=${catalogPerPage}&page=1` +
      `&orderby=date&order=desc&_fields=${fields}`;
    const firstRes = await request(firstUrl);
    if (!firstRes.ok) {
      const body = await firstRes.text().catch(() => '');
      throw new Error(`mangalivre respondeu HTTP ${firstRes.status}${body ? `: ${body.slice(0, 120)}` : ''}`);
    }
    const totalPages = Math.max(1, Number(firstRes.headers.get('x-wp-totalpages')) || 1);
    const firstRows = await firstRes.json().catch(() => []);
    const pages = [Array.isArray(firstRows) ? firstRows : []];

    if (totalPages > 1) {
      const rest = await Promise.all(Array.from({ length: totalPages - 1 }, (_, index) => {
        const url = `${SITE}/wp-json/wp/v2/manga?per_page=${catalogPerPage}&page=${index + 2}` +
          `&orderby=date&order=desc&_fields=${fields}`;
        return request(url)
          .then((res) => (res.ok ? res.json() : []))
          .catch(() => []);
      }));
      for (const rows of rest) if (Array.isArray(rows)) pages.push(rows);
    }

    const items = [];
    const genreCounts = new Map();
    for (const row of pages.flat()) {
      if (!row || !row.slug) continue;
      const genres = [];
      for (const cls of Array.isArray(row.class_list) ? row.class_list : []) {
        if (typeof cls !== 'string' || !cls.startsWith('genre-')) continue;
        const slug = cls.slice('genre-'.length);
        if (!slug || /^\d+$/.test(slug)) continue;
        if (!genres.includes(slug)) genres.push(slug);
      }
      for (const slug of genres) genreCounts.set(slug, (genreCounts.get(slug) || 0) + 1);
      items.push({
        wpId: Number(row.id) || 0,
        slug: String(row.slug),
        title: stripTags(row.title?.rendered || row.slug),
        date: String(row.date || ''),
        mediaId: Number(row.featured_media) || 0,
        genres,
        nsfw: genres.some((slug) => ML_NSFW_GENRES.includes(slug)),
      });
    }
    items.sort((a, b) => String(b.date).localeCompare(String(a.date)) || a.wpId - b.wpId);

    const genreList = [...genreCounts.entries()]
      .sort((a, b) => (b[1] - a[1]) || a[0].localeCompare(b[0]))
      .slice(0, genreLimit)
      .map(([slug]) => slug);

    const index = { items, genreSlugs: genreList };
    remember(key, index);
    return index;
  }

  async function genreOptions() {
    const key = 'genre-labels';
    const hit = cached(key);
    if (hit) return hit;
    const { genreSlugs } = await catalog();
    return remember(key, genreSlugs.map(genreLabel).filter(Boolean));
  }

  async function workSummary(workSlug) {
    const clean = String(workSlug || '');
    if (!clean) return null;
    const key = `summary|${clean}`;
    const hit = cached(key);
    if (hit) return hit;

    // Só usa o catálogo se ele já estiver em cache; senão consulta a REST (1 request).
    const index = cached('catalog');
    let entry = index?.items.find((item) => item.slug === clean)
      || index?.items.find((item) => {
        try { return decodeURIComponent(clean) === item.slug; } catch { return false; }
      });

    if (!entry) {
      let restSlug = clean;
      try { restSlug = decodeURIComponent(clean); } catch { /* mantém */ }
      const params = new URLSearchParams({
        slug: restSlug,
        per_page: '1',
        _fields: 'id,slug,title,featured_media,class_list',
      });
      const res = await request(`${SITE}/wp-json/wp/v2/manga?${params}`);
      if (!res.ok) return null;
      const rows = await res.json().catch(() => []);
      const row = Array.isArray(rows) ? rows[0] : null;
      if (!row) return null;
      const genres = (Array.isArray(row.class_list) ? row.class_list : [])
        .filter((cls) => typeof cls === 'string' && cls.startsWith('genre-'))
        .map((cls) => cls.slice('genre-'.length))
        .filter((slug) => slug && !/^\d+$/.test(slug));
      entry = {
        wpId: Number(row.id) || 0,
        slug: String(row.slug || clean),
        title: stripTags(row.title?.rendered || clean),
        mediaId: Number(row.featured_media) || 0,
        genres,
        nsfw: genres.some((slug) => ML_NSFW_GENRES.includes(slug)),
      };
    }

    let cover = MANGALIVRE_NO_COVER;
    if (entry.mediaId > 0) {
      const map = await covers([entry.mediaId]).catch(() => new Map());
      cover = map.get(entry.mediaId) || MANGALIVRE_NO_COVER;
    }

    const summary = {
      id: entry.wpId ? mlPrefix(entry.wpId) : '',
      slug: mlPrefix(entry.slug),
      title: entry.title,
      cover,
      nsfw: entry.nsfw,
    };
    return remember(key, summary);
  }

  /* ----- API do provedor ----- */

  /**
   * Catálogo / busca / filtros. `nsfw=0` oculta obras adultas.
   * O catálogo inteiro (páginas de 100 em paralelo) fica em cache por 5 min;
   * os filtros rodam sobre ele, então total e páginas ficam exatos.
   */
  async function list({ q = '', genre = '', type = '', status = '', sort = 'recent', page = 1, nsfw = true } = {}) {
    const query = stripTags(q).slice(0, 80);
    const wantedGenre = genreSlug(genre);
    const wantedType = ['MANGA', 'MANHWA', 'MANHUA', 'WEBTOON', 'NOVEL'].includes(type) ? type : '';
    const wantedStatus = ['RELEASING', 'COMPLETED', 'HIATUS', 'CANCELLED'].includes(status) ? status : '';
    const sortKey = ['recent', 'title', 'rating'].includes(sort) ? sort : 'recent';
    const pageNum = Math.max(1, Math.trunc(Number(page) || 1));
    const allowNsfw = allowNsfwParam(nsfw);
    const key = `list|${allowNsfw ? 'all' : 'sfw'}|${pageNum}|${wantedGenre}|${wantedType}|${wantedStatus}|${sortKey}|${query}`;

    const hit = cached(key);
    if (hit) return hit;

    const index = await catalog();
    const genreNames = await genreOptions();
    const empty = {
      host: MANGALIVRE_HOST,
      query,
      genre: wantedGenre,
      type: wantedType,
      status: wantedStatus,
      sort: sortKey,
      page: pageNum,
      pages: 0,
      size: pageSize,
      total: 0,
      nsfw: allowNsfw,
      genres: genreNames,
      results: [],
    };

    if (wantedType && wantedType !== 'MANGA') return remember(key, empty);
    if (wantedGenre && !index.items.some((item) => item.genres.includes(wantedGenre))) {
      return remember(key, empty);
    }

    let rows = index.items;
    if (!allowNsfw) rows = rows.filter((item) => !item.nsfw);
    if (wantedGenre) rows = rows.filter((item) => item.genres.includes(wantedGenre));
    if (query) {
      const words = normalizeText(query).split(/\s+/).filter(Boolean);
      if (words.length) {
        rows = rows.filter((item) => {
          const title = normalizeText(item.title);
          return words.every((word) => title.includes(word));
        });
      }
    }
    // O catálogo público do Manga Livre não expõe status por obra; o filtro
    // de status é ignorado aqui (o status aparece na ficha, via HTML).

    const sorted = [...rows];
    if (sortKey === 'title') {
      sorted.sort((a, b) => a.title.localeCompare(b.title, 'pt-BR', { sensitivity: 'base' }) || a.wpId - b.wpId);
    } else {
      sorted.sort((a, b) => String(b.date).localeCompare(String(a.date)) || a.wpId - b.wpId);
    }

    const total = sorted.length;
    const pages = total ? Math.max(1, Math.ceil(total / pageSize)) : 0;
    const slice = sorted.slice((pageNum - 1) * pageSize, pageNum * pageSize);
    const coverMap = await covers(slice.map((item) => item.mediaId));
    const results = slice.map((item) => ({
      id: mlPrefix(item.wpId || item.slug),
      slug: mlPrefix(item.slug),
      host: MANGALIVRE_HOST,
      title: item.title,
      altTitle: '',
      cover: coverMap.get(item.mediaId) || MANGALIVRE_NO_COVER,
      year: null,
      status: '',
      type: 'MANGA',
      contentRating: '',
      demographic: '',
      rating: 0,
      ratingCount: 0,
      chaptersCount: 0,
      nsfw: item.nsfw,
    }));

    return remember(key, { ...empty, page: pageNum, pages, total, results });
  }

  /** Ficha: obra + capítulos. Aceita slug (ou id do WordPress) com ou sem `ml:`. */
  async function work(ref) {
    const raw = stripMlPrefix(ref);
    if (!SAFE_REF.test(raw)) return null;
    const key = `work|${raw}`;
    const hit = cached(key);
    if (hit) return hit;

    let slug = raw;
    if (/^\d+$/.test(raw)) {
      const res = await request(`${SITE}/wp-json/wp/v2/manga/${raw}?_fields=slug`);
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`mangalivre respondeu HTTP ${res.status}`);
      const row = await res.json().catch(() => null);
      if (!row?.slug) return null;
      slug = String(row.slug);
    }

    const html = await fetchPage(`/manga/${slug}/`);
    if (html === null) return null;
    const out = parseWorkPage(html, slug, SITE);
    if (!out.title && !out.chapters.length) return null;
    return remember(key, out);
  }

  /** Capítulo: páginas (ou texto) e vizinhos. Aceita slug com ou sem `ml:`. */
  async function chapter(chapterRef) {
    const slug = stripMlPrefix(chapterRef);
    if (!SAFE_REF.test(slug)) return null;
    const key = `chapter|${slug}`;
    const hit = cached(key);
    if (hit) return hit;

    const html = await fetchPage(`/capitulo/${slug}/`);
    if (html === null) return null;
    const parsed = parseChapterPage(html, slug, SITE);
    if (!parsed.chapter.pages.length && !parsed.workSlug) return null;

    const summary = parsed.workSlug ? await workSummary(parsed.workSlug).catch(() => null) : null;
    const out = {
      host: MANGALIVRE_HOST,
      access: { allowed: true, reason: '' },
      chapter: {
        id: mlPrefix(slug),
        number: parsed.chapter.number,
        label: '',
        title: parsed.chapter.title,
        pages: parsed.chapter.pages,
        isNovel: false,
        content: '',
        authorNote: '',
        pageCount: parsed.chapter.pageCount,
        views: parsed.chapter.views,
      },
      work: {
        id: summary?.id || '',
        slug: parsed.workSlug ? mlPrefix(parsed.workSlug) : '',
        title: summary?.title || parsed.workTitle || '',
        cover: summary?.cover || MANGALIVRE_NO_COVER,
        contentRating: '',
        nsfw: Boolean(summary?.nsfw),
      },
      chapters: parsed.chapters,
      prev: parsed.prev,
      next: parsed.next,
    };
    return remember(key, out);
  }

  function clearCache() {
    cache.clear();
  }

  return {
    host: MANGALIVRE_HOST,
    site: SITE,
    pageSize,
    safeWorkRef,
    safeChapterId,
    list,
    work,
    chapter,
    clearCache,
  };
}
