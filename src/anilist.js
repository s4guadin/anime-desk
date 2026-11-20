import { seasonOffsets } from './offsets.js';

const ENDPOINT = 'https://graphql.anilist.co';
const HOME_TTL = 60 * 60 * 1000;
const ANIME_TTL = 6 * 60 * 60 * 1000;

const cache = new Map();
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const FIELDS = `
  id
  idMal
  title { romaji english native }
  coverImage { extraLarge large color }
  bannerImage
  description(asHtml: false)
  averageScore
  popularity
  seasonYear
  episodes
  format
  status
  genres
`;

const LIST_QUERY = `
  query ($page: Int, $perPage: Int, $sort: [MediaSort], $season: MediaSeason, $seasonYear: Int) {
    Page(page: $page, perPage: $perPage) {
      media(type: ANIME, isAdult: false, sort: $sort, season: $season, seasonYear: $seasonYear) {
        ${FIELDS}
      }
    }
  }
`;

const BY_ID_QUERY = `
  query ($id: Int) {
    Media(id: $id, type: ANIME) {
      ${FIELDS}
      episodes
      streamingEpisodes { title thumbnail url site }
    }
  }
`;

async function gql(query, variables = {}) {
  let lastError;

  for (let attempt = 1; attempt <= 2; attempt += 1) {
    let res;
    try {
      res = await fetch(ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'User-Agent': 'anime-desk/1.0',
        },
        body: JSON.stringify({ query, variables }),
        signal: AbortSignal.timeout(20_000),
      });
    } catch (err) {
      lastError = err;
      if (attempt === 2) throw err;
      await sleep(800);
      continue;
    }

    if (res.status === 429 || res.status >= 500) {
      lastError = new Error(`AniList respondeu HTTP ${res.status}`);
      if (attempt === 2) throw lastError;

      const retryAfter = Number(res.headers.get('retry-after'));
      const wait = Number.isFinite(retryAfter) && retryAfter > 0
        ? Math.min(retryAfter * 1000, 4000)
        : 1500;
      await sleep(wait);
      continue;
    }

    if (!res.ok) throw new Error(`AniList respondeu HTTP ${res.status}`);

    const json = await res.json();
    if (json.errors?.length) throw new Error(json.errors[0].message);
    return json.data;
  }

  throw lastError;
}

function cleanText(value) {
  return String(value || '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function clamp(text, max) {
  if (text.length <= max) return text;
  return `${text.slice(0, max).replace(/\s+\S*$/, '')}…`;
}

function normalize(media) {
  const titles = media.title || {};
  const romaji = titles.romaji || '';
  const english = titles.english || '';
  const native = titles.native || '';
  const title = romaji || english || native || 'Sem título';

  return {
    id: media.id,
    title,
    titleRomaji: romaji || title,
    titleEnglish: english,
    cover: media.coverImage?.extraLarge || media.coverImage?.large || '',
    accent: media.coverImage?.color || '#7c5cff',
    banner: media.bannerImage || media.coverImage?.extraLarge || '',
    description: clamp(cleanText(media.description), 700),
    score: media.averageScore ?? null,
    year: media.seasonYear ?? null,
    episodes: media.episodes ?? null,
    format: media.format || '',
    status: media.status || '',
    genres: Array.isArray(media.genres) ? media.genres : [],
  };
}

/**
 * Os títulos de episódio vêm do AniList via `streamingEpisodes`, no formato do
 * site de streaming que os cadastrou: "Episódio 12 - Nome", "Episode 12 - Name",
 * "Ep. 12 - Name". O número sai do prefixo; o resto é o nome.
 */
const EP_PREFIX =
  /^\s*(?:epis[oó]dio|episode|ep\.?|cap[ií]tulo)\s*#?\s*(\d{1,5})\s*(?:[-–—:]\s*)?(.*)$/i;
const NUM_PREFIX = /^\s*#?(\d{1,5})\s*[-–—:]\s*(.+)$/;

function parseEpisodeTitle(raw) {
  const text = cleanText(raw);
  if (!text) return { number: null, title: '' };

  const prefixed = EP_PREFIX.exec(text) || NUM_PREFIX.exec(text);
  if (!prefixed) return { number: null, title: '' };

  return { number: Number(prefixed[1]), title: prefixed[2].trim() };
}

function normalizeEpisodes(list) {
  const seen = new Set();
  const out = [];

  for (const entry of Array.isArray(list) ? list : []) {
    const { number, title } = parseEpisodeTitle(entry?.title);
    if (!Number.isFinite(number) || number < 1 || seen.has(number)) continue;
    seen.add(number);
    out.push({
      number,
      title,
      thumbnail: entry?.thumbnail || '',
      site: entry?.site || '',
    });
  }

  return out.sort((a, b) => a.number - b.number);
}

function unique(items) {  const seen = new Set();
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

function currentSeason() {
  const now = new Date();
  const month = now.getUTCMonth() + 1;
  const year = now.getUTCFullYear();
  if (month <= 3) return { season: 'WINTER', label: 'inverno', year };
  if (month <= 6) return { season: 'SPRING', label: 'primavera', year };
  if (month <= 9) return { season: 'SUMMER', label: 'verão', year };
  return { season: 'FALL', label: 'outono', year };
}

async function list({ page = 1, perPage = 20, sort = ['POPULARITY_DESC'], season, seasonYear } = {}) {
  const variables = { page, perPage, sort };
  if (season) variables.season = season;
  if (seasonYear) variables.seasonYear = seasonYear;

  const data = await gql(LIST_QUERY, variables);
  return (data.Page?.media || []).filter(Boolean).map(normalize);
}

/** Catálogo da home: hero + fileiras + gêneros. Quatro chamadas no total. */
export async function home() {
  const hit = cache.get('home');
  if (hit && Date.now() - hit.at < HOME_TTL) return hit.value;

  const { season, label, year } = currentSeason();

  const [trending, seasonal, popular, best] = await Promise.all([
    list({ sort: ['TRENDING_DESC'], perPage: 20 }),
    list({ sort: ['POPULARITY_DESC'], perPage: 20, season, seasonYear: year }),
    list({ sort: ['POPULARITY_DESC'], perPage: 20 }),
    list({ sort: ['SCORE_DESC'], perPage: 20 }),
  ]);

  const pool = unique([...trending, ...seasonal, ...popular, ...best]);

  const value = {
    hero: unique([...trending, ...seasonal]).slice(0, 6),
    sections: [
      { id: 'trending', title: 'Em alta agora', items: unique(trending) },
      { id: 'season', title: `Temporada de ${label} ${year}`, items: unique(seasonal) },
      { id: 'popular', title: 'Populares de todos os tempos', items: unique(popular) },
      { id: 'top', title: 'Aclamados pela crítica', items: unique(best) },
      { id: 'discover', title: 'Descubra algo novo', items: pool },
    ],
    genres: topGenres(pool),
    updatedAt: Date.now(),
  };

  cache.set('home', { at: Date.now(), value });
  return value;
}

/** Metadados de um anime específico (usado ao abrir direto por id). */
export async function animeById(id) {
  const key = `anime:${id}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ANIME_TTL) return hit.value;

  const data = await gql(BY_ID_QUERY, { id });
  if (!data.Media) return null;

  const value = {
    ...normalize(data.Media),
    idMal: data.Media.idMal ?? null,
    episodeTitles: normalizeEpisodes(data.Media.streamingEpisodes),
    seasonOffsets: seasonOffsets(data.Media.id),
  };
  cache.set(key, { at: Date.now(), value });
  return value;
}
