const BASE = 'https://kitsu.io/api/edge';
const UA = 'anime-desk/1.0';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchJson(url, attempt = 1) {
  const res = await fetch(url, {
    headers: {
      Accept: 'application/vnd.api+json',
      'User-Agent': UA,
    },
    signal: AbortSignal.timeout(20_000),
  });

  if ((res.status === 429 || res.status >= 500) && attempt < 3) {
    await sleep(900 * attempt);
    return fetchJson(url, attempt + 1);
  }

  if (!res.ok) throw new Error(`Kitsu respondeu HTTP ${res.status}`);
  return res.json();
}

function animeUrl({ limit = 20, sort = '-userCount', season, year, status } = {}) {
  const params = new URLSearchParams();
  params.set('page[limit]', String(limit));
  params.set('page[offset]', '0');
  params.set('sort', sort);
  params.set('include', 'categories');
  if (season) params.set('filter[season]', season);
  if (year) params.set('filter[seasonYear]', String(year));
  if (status) params.set('filter[status]', status);
  return `${BASE}/anime?${params.toString()}`;
}

function cleanText(value) {
  return String(value || '').replace(/\s+/g, ' ').trim();
}

function clamp(text, max) {
  if (text.length <= max) return text;
  return `${text.slice(0, max).replace(/\s+\S*$/, '')}…`;
}

function currentSeason() {
  const now = new Date();
  const month = now.getUTCMonth() + 1;
  const year = now.getUTCFullYear();
  if (month <= 3) return { season: 'winter', label: 'inverno', year };
  if (month <= 6) return { season: 'spring', label: 'primavera', year };
  if (month <= 9) return { season: 'summer', label: 'verão', year };
  return { season: 'fall', label: 'outono', year };
}

function categoryMap(responses) {
  const map = new Map();
  for (const response of responses) {
    for (const included of response?.included || []) {
      if (included.type === 'categories') {
        map.set(included.id, included.attributes?.title || '');
      }
    }
  }
  return map;
}

function normalize(item, categories) {
  const a = item.attributes || {};
  const titles = a.titles || {};
  const romaji = titles.en_jp || titles.ja_jp || a.canonicalTitle || '';
  const english = titles.en || '';
  const title = romaji || english || a.canonicalTitle || 'Sem título';
  const cover = a.posterImage?.large || a.posterImage?.original || '';
  const banner = a.coverImage?.large || a.coverImage?.original || cover;
  const year = a.startDate ? Number(String(a.startDate).slice(0, 4)) || null : null;
  const score = a.averageRating ? Math.round(Number(a.averageRating)) : null;

  const genres = (item.relationships?.categories?.data || [])
    .map((ref) => categories.get(ref.id))
    .filter(Boolean);

  return {
    id: item.id,
    title,
    titleRomaji: romaji || title,
    titleEnglish: english,
    cover,
    accent: '#7c5cff',
    banner,
    description: clamp(cleanText(a.synopsis), 700),
    score,
    year,
    episodes: a.episodeCount ?? null,
    format: a.subtype ? String(a.subtype).toUpperCase() : '',
    status: a.status || '',
    genres,
  };
}

function normalizeList(response, categories) {
  return (response?.data || []).filter(Boolean).map((item) => normalize(item, categories));
}

function unique(items) {
  const seen = new Set();
  return items.filter((item) => {
    if (seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
}

function topGenres(items, limit = 16) {
  const counts = new Map();
  for (const item of items) {
    for (const genre of item.genres) {
      counts.set(genre, (counts.get(genre) || 0) + 1);
    }
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([genre]) => genre);
}

/**
 * Fonte alternativa de catálogo (Kitsu). Usada quando o AniList responde 429.
 * Quatro requisições sequenciais para respeitar o rate limit.
 */
export async function home() {
  const { season, label, year } = currentSeason();

  const seasonalResponse = await fetchJson(animeUrl({ season, year, sort: '-userCount' }));
  await sleep(250);
  const airingResponse = await fetchJson(animeUrl({ status: 'current', sort: '-userCount' }));
  await sleep(250);
  const popularResponse = await fetchJson(animeUrl({ sort: '-userCount' }));
  await sleep(250);
  const topResponse = await fetchJson(animeUrl({ sort: '-averageRating' }));

  const categories = categoryMap([seasonalResponse, airingResponse, popularResponse, topResponse]);

  const seasonal = normalizeList(seasonalResponse, categories);
  const airing = normalizeList(airingResponse, categories);
  const popular = normalizeList(popularResponse, categories);
  const top = normalizeList(topResponse, categories);

  const pool = unique([...seasonal, ...airing, ...popular, ...top]);
  const heroPool = unique([...seasonal, ...airing, ...popular]);
  const rated = heroPool.filter((item) => item.score && item.banner);

  return {
    hero: (rated.length >= 3 ? rated : heroPool).slice(0, 6),
    sections: [
      { id: 'trending', title: 'Em alta agora', items: unique(airing) },
      { id: 'season', title: `Temporada de ${label} ${year}`, items: unique(seasonal) },
      { id: 'popular', title: 'Populares de todos os tempos', items: unique(popular) },
      { id: 'top', title: 'Aclamados pela crítica', items: unique(top) },
      { id: 'discover', title: 'Descubra algo novo', items: pool },
    ],
    genres: topGenres(pool),
    updatedAt: Date.now(),
  };
}
