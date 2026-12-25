/**
 * Núcleo do provedor de mangás (Nexus, nexusmangas.com), compartilhado entre
 * o servidor Node (src/nexus.js) e o Cloudflare Worker (worker/worker.js).
 *
 * O site do Nexus é um SPA que fala direto com o Supabase dele. Aqui o mesmo
 * backend é consultado do lado do servidor, com a chave anônima pública:
 *
 *   GET  {supabase}/rest/v1/works?...      catálogo (PostgREST)
 *   GET  {supabase}/rest/v1/genres         gêneros
 *   GET  {supabase}/rest/v1/themes         temas
 *   GET  {supabase}/rest/v1/formats        formatos
 *   GET  {supabase}/rest/v1/chapters       capítulos (só colunas liberadas)
 *   POST {supabase}/rest/v1/rpc/get_chapter_counts_by_work
 *   POST {supabase}/functions/v1/read-chapter   { chapterId } -> páginas
 *
 * Capas e páginas ficam em https://assets.nexusmangas.com.
 */

export const NEXUS_SUPABASE = 'https://supabase.nexusmangas.com';
export const NEXUS_ASSETS = 'https://assets.nexusmangas.com';

// Chave anônima pública do app do Nexus (vai embutida no bundle deles).
export const NEXUS_ANON_KEY =
  'eyJ0eXAiOiJKV1QiLCJhbGciOiJIUzI1NiJ9.' +
  'eyJpc3MiOiJzdXBhYmFzZSIsImlhdCI6MTc4NzgwMjAwMCwiZXhwIjo0OTQzNDc1NjAwLCJyb2xlIjoiYW5vbiJ9.' +
  'Cnl8Jw2DeKe84OAkmJYfO33xlcZsw0TC2Nw_il0tpRs';

export const NEXUS_TTL_MS = 5 * 60 * 1000;
export const NEXUS_MAX_ENTRIES = 200;
export const NEXUS_PAGE_SIZE = 30;

export const SAFE_REF = /^[A-Za-z0-9][A-Za-z0-9_-]{0,160}$/;
export const SAFE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const MANGA_TYPES = ['MANGA', 'MANHWA', 'MANHUA', 'WEBTOON', 'NOVEL'];
export const MANGA_STATUSES = ['RELEASING', 'COMPLETED', 'HIATUS', 'CANCELLED'];

export const MANGA_SORTS = {
  recent: 'created_at.desc',
  title: 'title.asc',
  rating: 'avg_rating.desc.nullslast,rating_count.desc',
};

// NSFW = rating adulto no Nexus (`content_rating` ou o array `content_ratings`)
// ou gênero Hentai. GORE e SUGGESTIVE não entram no filtro.
export const NSFW_RATINGS = ['ADULT', 'EROTICA', 'SEXUAL_VIOLENCE'];
export const NSFW_GENRES = ['Hentai'];
export const NSFW_RATINGS_FILTER = `not.ov.{${NSFW_RATINGS.join(',')}}`;

/** `nsfw` na query: ausente/vazio = mostra tudo; 0/false/off/no = oculta NSFW. */
export function allowNsfwParam(value) {
  if (value === undefined || value === null || value === '') return true;
  const raw = String(value).trim().toLowerCase();
  return !['0', 'false', 'off', 'no'].includes(raw);
}

/** Obra com rating adulto (primário ou no array `content_ratings`). */
export function isNsfwWork(row) {
  if (!row || typeof row !== 'object') return false;
  const ratings = [row.content_rating, ...(Array.isArray(row.content_ratings) ? row.content_ratings : [])]
    .map((value) => String(value || '').trim().toUpperCase())
    .filter(Boolean);
  return ratings.some((value) => NSFW_RATINGS.includes(value));
}

const WORK_CARD_FIELDS =
  'id,slug,title,alternative_title,cover_url,status,type,release_year,' +
  'content_rating,demographic,avg_rating,rating_count,created_at';

const WORK_DETAIL_FIELDS =
  '*,scan:scans(id,name),work_genres(genre_id),work_themes(theme_id),' +
  'work_formats(format_id,format:formats(*))';

const CHAPTER_FIELDS = 'id,work_id,number,chapter_label,title,published_at,is_novel';

export function safeWorkRef(value) {
  return SAFE_REF.test(String(value || ''));
}

export function safeChapterId(value) {
  return SAFE_UUID.test(String(value || ''));
}

function normalizeBase(value, fallback) {
  const clean = String(value || '').trim().replace(/\/+$/, '');
  return clean || fallback;
}

/** Caminho relativo do Storage -> URL absoluta em assets.nexusmangas.com. */
export function assetUrl(path, assets = NEXUS_ASSETS) {
  const value = String(path || '').trim();
  if (!value) return '';
  if (/^https:\/\//i.test(value)) return value;
  return `${assets}/${value.replace(/^\/+/, '')}`;
}

export function yearOf(value) {
  if (!value) return null;
  const year = Number(String(value).slice(0, 4));
  return Number.isInteger(year) && year > 1900 ? year : null;
}

/** Limpa o termo de busca para o filtro `or` do PostgREST. */
export function cleanSearch(value) {
  return String(value || '')
    .replace(/[(),*\\:"'`;]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
}

function numberOr(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

// Content-Range do PostgREST: "0-29/1032" -> { start, end, total }.
// Resposta vazia de contagem vem como "*/0" -> { start: 0, end: 0, total: 0 }.
export function parseContentRange(value) {
  const raw = String(value || '').trim();
  const match = raw.match(/^(?:(\d+)-(\d+)|\*)\/(\d+|\*)$/);
  if (!match) return { start: 0, end: 0, total: null };
  const start = match[1] !== undefined ? Number(match[1]) : 0;
  const end = match[2] !== undefined ? Number(match[2]) : 0;
  const total = match[3] === '*' ? null : Number(match[3]);
  return { start, end, total };
}

export function normalizeMangaCard(row, chaptersCount = 0, extra = {}) {
  return {
    id: row.id,
    slug: row.slug || row.id,
    title: row.title || row.slug || '',
    altTitle: row.alternative_title || '',
    cover: assetUrl(row.cover_url),
    year: yearOf(row.release_year),
    status: row.status || '',
    type: row.type || '',
    contentRating: row.content_rating || '',
    demographic: row.demographic || '',
    rating: numberOr(row.avg_rating, 0),
    ratingCount: numberOr(row.rating_count, 0),
    chaptersCount: numberOr(chaptersCount, 0),
    nsfw: extra.nsfw !== undefined ? Boolean(extra.nsfw) : isNsfwWork(row),
  };
}

function normalizeChapterRow(row) {
  return {
    id: row.id,
    number: numberOr(row.number, 0),
    label: row.chapter_label || '',
    title: row.title || '',
    publishedAt: row.published_at || row.created_at || null,
    isNovel: Boolean(row.is_novel),
  };
}

/** Resposta de `read-chapter` -> formato do nosso leitor. */
export function normalizeReaderPayload(payload) {
  const chapter = payload?.chapter || {};
  const work = payload?.work || chapter.work || {};
  const chapters = (payload?.allChapters || [])
    .map(normalizeChapterRow)
    .sort((a, b) => a.number - b.number || String(a.id).localeCompare(String(b.id)));

  const index = chapters.findIndex((entry) => entry.id === chapter.id);
  const prev = index > 0 ? chapters[index - 1] : null;
  const next = index >= 0 && index < chapters.length - 1 ? chapters[index + 1] : null;

  return {
    access: {
      allowed: payload?.access ? payload.access.allowed !== false : true,
      reason: payload?.access?.reason || '',
    },
    chapter: {
      id: chapter.id || '',
      number: numberOr(chapter.number, 0),
      label: chapter.chapter_label || '',
      title: chapter.title || '',
      pages: (Array.isArray(chapter.pages) ? chapter.pages : [])
        .map((page) => assetUrl(page))
        .filter(Boolean),
      isNovel: Boolean(chapter.is_novel),
      content: chapter.content || '',
      authorNote: chapter.author_note || '',
      pageCount: numberOr(chapter.page_count, 0),
      views: numberOr(chapter.views, 0),
    },
    work: {
      id: work.id || chapter.work_id || '',
      slug: work.slug || '',
      title: work.title || '',
      cover: assetUrl(work.cover_url || ''),
      contentRating: work.content_rating || '',
      nsfw: isNsfwWork(work),
    },
    chapters,
    prev,
    next,
  };
}

function normalizeWorkDetail(row, { genres, themes, formats, chapters }) {
  const genreNames = new Map(genres.map((g) => [g.id, g.name]));
  const themeNames = new Map(themes.map((t) => [t.id, t.name]));
  const formatNames = new Map(formats.map((f) => [f.id, f.name]));

  const pick = (list, map) => (Array.isArray(list) ? list : [])
    .map((entry) => map.get(entry.genre_id ?? entry.theme_id ?? entry.format_id))
    .filter(Boolean);

  const genreNamesForWork = pick(row.work_genres, genreNames);

  return {
    id: row.id,
    slug: row.slug || row.id,
    title: row.title || '',
    altTitle: row.alternative_title || '',
    description: row.description || '',
    cover: assetUrl(row.cover_url),
    year: yearOf(row.release_year),
    status: row.status || '',
    type: row.type || '',
    demographic: row.demographic || '',
    contentRating: row.content_rating || '',
    nsfw: isNsfwWork(row) || genreNamesForWork.some((name) => NSFW_GENRES.includes(name)),
    author: row.author || '',
    artist: row.artist || '',
    rating: numberOr(row.avg_rating, 0),
    ratingCount: numberOr(row.rating_count, 0),
    licensed: Boolean(row.is_licensed),
    officialUrl: row.official_url || '',
    scan: row.scan?.name || '',
    genres: genreNamesForWork,
    themes: pick(row.work_themes, themeNames),
    formats: pick(row.work_formats, formatNames),
    chapters: (chapters || [])
      .filter((entry) => entry && entry.id)
      .map(normalizeChapterRow)
      .sort((a, b) => a.number - b.number || String(a.id).localeCompare(String(b.id))),
  };
}

/**
 * Cria o provedor com o próprio cache. `fetchImpl` existe para testes.
 */
export function createNexus({
  supabase = NEXUS_SUPABASE,
  assets = NEXUS_ASSETS,
  anonKey = NEXUS_ANON_KEY,
  ttl = NEXUS_TTL_MS,
  maxEntries = NEXUS_MAX_ENTRIES,
  pageSize = NEXUS_PAGE_SIZE,
  fetchImpl,
} = {}) {
  const SUPABASE = normalizeBase(supabase, NEXUS_SUPABASE);
  const ASSETS = normalizeBase(assets, NEXUS_ASSETS);
  const KEY = String(anonKey || '');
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

  function authHeaders(extra = {}) {
    return {
      apikey: KEY,
      Authorization: `Bearer ${KEY}`,
      Accept: 'application/json',
      ...extra,
    };
  }

  async function request(url, { init = {}, retry = 1 } = {}) {
    let lastErr;
    for (let attempt = 0; attempt <= retry; attempt += 1) {
      try {
        return await doFetch(url, { ...init, signal: AbortSignal.timeout(15_000) });
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr;
  }

  async function rest(pathname, { count = false, headers = {} } = {}) {
    const url = `${SUPABASE}/rest/v1/${pathname}`;
    const extra = { ...headers };
    if (count) extra.Prefer = 'count=exact';
    const res = await request(url, { init: { headers: authHeaders(extra) } });

    if (res.status === 416) {
      const total = parseContentRange(res.headers.get('content-range')).total;
      return { rows: [], total: total || 0 };
    }
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`nexus respondeu HTTP ${res.status}${body ? `: ${body.slice(0, 120)}` : ''}`);
    }
    const rows = await res.json();
    const total = count ? parseContentRange(res.headers.get('content-range')).total : null;
    return { rows: Array.isArray(rows) ? rows : [], total };
  }

  async function rpc(name, body) {
    const res = await request(`${SUPABASE}/rest/v1/rpc/${name}`, {
      init: {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(body),
      },
    });
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    return Array.isArray(data) ? data : null;
  }

  async function genres() {
    const key = 'genres';
    const hit = cached(key);
    if (hit) return hit;
    const { rows } = await rest('genres?select=id,name&order=priority.desc,name.asc');
    return remember(key, rows);
  }

  async function themes() {
    const key = 'themes';
    const hit = cached(key);
    if (hit) return hit;
    const { rows } = await rest('themes?select=id,name');
    return remember(key, rows);
  }

  async function formats() {
    const key = 'formats';
    const hit = cached(key);
    if (hit) return hit;
    const { rows } = await rest('formats?select=id,name');
    return remember(key, rows);
  }

  /** Catálogo / busca / filtros com paginação no servidor. `nsfw=0` oculta obras 18+. */
  async function list({ q = '', genre = '', type = '', status = '', sort = 'recent', page = 1, nsfw = true } = {}) {
    const query = cleanSearch(q);
    const wantedGenre = String(genre || '').trim();
    const wantedType = MANGA_TYPES.includes(type) ? type : '';
    const wantedStatus = MANGA_STATUSES.includes(status) ? status : '';
    const sortKey = Object.hasOwn(MANGA_SORTS, sort) ? sort : 'recent';
    const pageNum = Math.max(1, Math.trunc(Number(page) || 1));
    const allowNsfw = allowNsfwParam(nsfw);
    const key = `list|${allowNsfw ? 'all' : 'sfw'}|${pageNum}|${wantedGenre}|${wantedType}|${wantedStatus}|${sortKey}|${query}`;

    const hit = cached(key);
    if (hit) return hit;

    const genreList = await genres().catch(() => []);
    const genreNames = genreList
      .map((g) => g.name)
      .filter((name) => name && (allowNsfw || !NSFW_GENRES.includes(name)));
    const nsfwGenreIds = new Set(
      genreList.filter((g) => NSFW_GENRES.includes(g.name)).map((g) => g.id),
    );
    const empty = {
      query, genre: wantedGenre, type: wantedType, status: wantedStatus, sort: sortKey,
      page: pageNum, pages: 0, size: pageSize, total: 0, nsfw: allowNsfw,
      genres: genreNames,
      results: [],
    };

    const params = new URLSearchParams();
    let select = WORK_CARD_FIELDS;
    const filterGenre = Boolean(wantedGenre);

    if (filterGenre) {
      const wanted = genreList.find((g) => g.name === wantedGenre);
      if (!wanted) return remember(key, empty);
      select += ',work_genres!inner(genre_id)';
      params.set('work_genres.genre_id', `eq.${wanted.id}`);
    } else {
      select += ',work_genres(genre_id)';
    }
    params.set('select', select);

    if (!allowNsfw) params.set('content_ratings', NSFW_RATINGS_FILTER);

    if (query) {
      const like = `*${query}*`;
      const fields = ['title', 'alternative_title', 'author', 'artist'];
      params.set('or', `(${fields.map((field) => `${field}.ilike.${like}`).join(',')})`);
    }
    if (wantedType) params.set('type', `eq.${wantedType}`);
    if (wantedStatus) params.set('status', `eq.${wantedStatus}`);

    const offset = (pageNum - 1) * pageSize;
    params.set('order', MANGA_SORTS[sortKey]);
    params.set('limit', String(pageSize));
    params.set('offset', String(offset));

    const { rows, total } = await rest(`works?${params}`, { count: true });
    const totalCount = total ?? rows.length;
    const pages = total === null ? (rows.length === pageSize ? pageNum + 1 : pageNum) : Math.max(1, Math.ceil(total / pageSize));

    const counts = new Map();
    const ids = rows.map((row) => row.id).filter(Boolean);
    if (ids.length) {
      const rpcRows = await rpc('get_chapter_counts_by_work', { p_work_ids: ids }).catch(() => null);
      for (const entry of rpcRows || []) counts.set(entry.work_id, Number(entry.chapter_count) || 0);
    }

    const results = rows.map((row) => {
      const rowGenres = Array.isArray(row.work_genres) ? row.work_genres : [];
      const byGenre = rowGenres.some((entry) => nsfwGenreIds.has(entry.genre_id));
      return normalizeMangaCard(row, counts.get(row.id) || 0, {
        nsfw: isNsfwWork(row) || byGenre,
      });
    });
    return remember(key, {
      ...empty,
      page: pageNum,
      pages,
      total: totalCount,
      genres: genreNames,
      results,
    });
  }

  /** Ficha: obra + capítulos. Aceita slug ou id (UUID). */
  async function work(ref) {
    const value = String(ref || '').trim();
    if (!safeWorkRef(value)) return null;
    const key = `work|${value}`;
    const hit = cached(key);
    if (hit) return hit;

    const byId = SAFE_UUID.test(value);
    const filter = byId ? `id=eq.${value}` : `slug=eq.${encodeURIComponent(value)}`;
    const [detail, genreList, themeList, formatList] = await Promise.all([
      rest(`works?select=${encodeURIComponent(WORK_DETAIL_FIELDS)}&${filter}&limit=1`),
      genres().catch(() => []),
      themes().catch(() => []),
      formats().catch(() => []),
    ]);

    const row = detail.rows[0];
    if (!row) return null;

    const now = encodeURIComponent(new Date().toISOString());
    const chapterRows = await rest(
      `chapters?select=${encodeURIComponent(CHAPTER_FIELDS)}&work_id=eq.${row.id}` +
      `&published_at=lte.${now}&order=number.asc&limit=5000`,
    ).catch(() => ({ rows: [] }));

    const out = normalizeWorkDetail(row, {
      genres: genreList,
      themes: themeList,
      formats: formatList,
      chapters: chapterRows.rows,
    });
    return remember(key, out);
  }

  /** Capítulo: páginas (ou texto, em novel) e vizinhos. */
  async function chapter(chapterId) {
    const id = String(chapterId || '').trim();
    if (!safeChapterId(id)) return null;
    const key = `chapter|${id}`;
    const hit = cached(key);
    if (hit) return hit;

    const res = await request(`${SUPABASE}/functions/v1/read-chapter`, {
      init: {
        method: 'POST',
        headers: authHeaders({
          'Content-Type': 'application/json',
          'x-nexus-client': 'reader-v4',
        }),
        body: JSON.stringify({ chapterId: id }),
      },
    });
    if (res.status === 404) return null;
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`nexus respondeu HTTP ${res.status}${body ? `: ${body.slice(0, 120)}` : ''}`);
    }

    const payload = await res.json().catch(() => null);
    if (!payload || !payload.chapter || !payload.chapter.id) return null;

    const out = normalizeReaderPayload(payload);
    out.chapter.pages = out.chapter.pages.map((page) => assetUrl(page, ASSETS));
    out.work.cover = assetUrl(payload?.work?.cover_url || '', ASSETS);
    return remember(key, out);
  }

  function clearCache() {
    cache.clear();
  }

  return {
    supabase: SUPABASE,
    assets: ASSETS,
    pageSize,
    safeWorkRef,
    safeChapterId,
    list,
    work,
    chapter,
    clearCache,
  };
}
