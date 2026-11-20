import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

/**
 * Nomes de episódio sob demanda pelo Kitsu.
 *
 * O AniList só publica parte dos episódios (`streamingEpisodes`). O Kitsu lista a
 * série inteira com número canônico por episódio, mas pedir a lista toda custa
 * dezenas de requisições. Então a busca é por número: `page[offset]=n-1` com
 * `limit=1` devolve exatamente o episódio n. O resultado fica em disco por 30 dias.
 *
 * `season-offsets.json` na raiz converte numeração de temporada em numeração
 * absoluta antes da consulta, nas séries contínuas.
 */

const BASE = 'https://kitsu.io/api/edge';
const DIR = path.join(process.cwd(), 'data', 'episodes');
const TTL = 30 * 24 * 60 * 60 * 1000;
const MAX_NUMBERS = 40;
const DELAY = 90;
const UA = 'anime-desk/1.0 (+https://github.com/s4guadin/anime-desk)';

fs.mkdirSync(DIR, { recursive: true });

const inflight = new Map();
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function cacheFile(anilistId) {
  return path.join(DIR, `${anilistId}.json`);
}

async function getJson(url) {
  const res = await fetch(url, {
    headers: { Accept: 'application/vnd.api+json', 'User-Agent': UA },
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) throw new Error(`kitsu respondeu HTTP ${res.status}`);
  return res.json();
}

function norm(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function readCache(anilistId) {
  try {
    const raw = JSON.parse(fs.readFileSync(cacheFile(anilistId), 'utf8'));
    if (!raw || typeof raw !== 'object') return null;
    if (Date.now() - Number(raw.at || 0) > TTL) return null;
    return {
      kitsuId: raw.kitsuId ? String(raw.kitsuId) : null,
      titles: raw.titles && typeof raw.titles === 'object' ? raw.titles : {},
      misses: Array.isArray(raw.misses) ? raw.misses : [],
    };
  } catch {
    return null;
  }
}

async function writeCache(anilistId, state) {
  try {
    await fsp.writeFile(
      cacheFile(anilistId),
      JSON.stringify({ at: Date.now(), kitsuId: state.kitsuId, titles: state.titles, misses: state.misses }),
    );
  } catch {
    /* cache é otimização */
  }
}

/** Acha o id do Kitsu pelo título, sem adivinhar: exige casamento de nome. */
async function findKitsu(candidates) {
  const wanted = candidates.map(norm).filter((value) => value.length > 2);
  if (!wanted.length) return null;

  const json = await getJson(
    `${BASE}/anime?filter[text]=${encodeURIComponent(candidates[0])}&page[limit]=6`,
  );
  const results = Array.isArray(json?.data) ? json.data : [];

  const names = (node) => [
    node?.attributes?.canonicalTitle,
    node?.attributes?.titles?.en,
    node?.attributes?.titles?.en_jp,
    node?.attributes?.slug?.replace(/-/g, ' '),
  ].map(norm).filter(Boolean);

  for (const node of results) {
    if (names(node).some((name) => wanted.includes(name))) return String(node.id);
  }

  for (const node of results) {
    for (const name of names(node)) {
      for (const candidate of wanted) {
        if (name.startsWith(candidate) || candidate.startsWith(name)) return String(node.id);
      }
    }
  }

  return null;
}

/** Resolve até MAX_NUMBERS episódios por número absoluto. */
async function resolve(anilistId, candidates, numbers) {
  const state = readCache(anilistId) || { kitsuId: null, titles: {}, misses: [] };
  const misses = new Set(state.misses);

  const pending = numbers.filter((n) => !state.titles[n] && !misses.has(n));
  if (!pending.length) return state.titles;

  if (!state.kitsuId) {
    state.kitsuId = await findKitsu(candidates);
    if (!state.kitsuId) {
      await writeCache(anilistId, state);
      return state.titles;
    }
  }

  for (const number of pending.slice(0, MAX_NUMBERS)) {
    const url =
      `${BASE}/anime/${state.kitsuId}/episodes?page[limit]=1` +
      `&page[offset]=${number - 1}&sort=number`;
    try {
      const json = await getJson(url);
      const node = Array.isArray(json?.data) ? json.data[0] : null;
      const found = Number(node?.attributes?.number);
      const title = String(node?.attributes?.canonicalTitle || '').trim();

      if (found === number && title) {
        state.titles[number] = title;
        misses.delete(number);
      } else {
        misses.add(number);
      }
    } catch (err) {
      console.error(`[episodios] kitsu #${number} falhou:`, err.message);
      break;
    }
    await sleep(DELAY);
  }

  state.misses = [...misses];
  await writeCache(anilistId, state);
  return state.titles;
}

/**
 * Devolve { [numero]: titulo } para os números pedidos.
 * `candidates` são os títulos romaji/inglês usados para achar o anime no Kitsu.
 */
export async function lookupTitles(anilistId, candidates, numbers) {
  const wanted = [...new Set(
    (Array.isArray(numbers) ? numbers : [])
      .map(Number)
      .filter((n) => Number.isInteger(n) && n >= 1 && n <= 5000),
  )].sort((a, b) => a - b).slice(0, MAX_NUMBERS);

  if (!wanted.length) return {};

  const key = `${anilistId}:${wanted.join(',')}`;
  if (inflight.has(key)) return inflight.get(key);

  const task = (async () => {
    try {
      const titles = await resolve(anilistId, candidates, wanted);
      const out = {};
      for (const number of wanted) {
        if (titles[number]) out[number] = titles[number];
      }
      return out;
    } catch (err) {
      console.error('[episodios] falha:', err.message);
      return {};
    } finally {
      inflight.delete(key);
    }
  })();

  inflight.set(key, task);
  return task;
}
