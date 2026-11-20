import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

/**
 * Nomes de episódio por temporada, do TVmaze — sem chave de API.
 *
 * O TVmaze numera como os trackers (temporada 2, episódio 7), o que resolve os
 * animes de entrada única no AniList, onde a numeração é absoluta (Black Clover,
 * One Piece, Naruto). Uma consulta por série devolve a lista inteira.
 *
 * Cache em data/tvmaze/<anilistId>.json por 30 dias.
 */

const BASE = 'https://api.tvmaze.com';
const DIR = path.join(process.cwd(), 'data', 'tvmaze');
const TTL = 30 * 24 * 60 * 60 * 1000;
const UA = 'anime-desk/1.0 (+https://github.com/s4guadin/anime-desk)';

fs.mkdirSync(DIR, { recursive: true });

const inflight = new Map();

function cacheFile(id) {
  return path.join(DIR, `${id}.json`);
}

function norm(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function readCache(id) {
  try {
    const raw = JSON.parse(fs.readFileSync(cacheFile(id), 'utf8'));
    if (!raw || Date.now() - Number(raw.at || 0) > TTL) return null;
    return raw;
  } catch {
    return null;
  }
}

async function writeCache(id, payload) {
  try {
    await fsp.writeFile(cacheFile(id), JSON.stringify({ at: Date.now(), ...payload }));
  } catch {
    /* cache é otimização */
  }
}

async function getJson(url) {
  const res = await fetch(url, {
    headers: { Accept: 'application/json', 'User-Agent': UA },
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) throw new Error(`tvmaze respondeu HTTP ${res.status}`);
  return res.json();
}

/** Escolhe a série certa pelo nome; devolve null em vez de adivinhar errado. */
function pickShow(results, candidates) {
  const wanted = candidates.map(norm).filter((value) => value.length > 2);
  if (!wanted.length) return null;

  const ranked = results
    .map((item) => ({ show: item?.show, score: Number(item?.score) || 0 }))
    .filter((item) => item.show?.id)
    .sort((a, b) => b.score - a.score);

  for (const { show } of ranked) {
    const name = norm(show.name);
    if (!name) continue;
    if (wanted.some((candidate) => candidate === name)) return show;
  }

  for (const { show } of ranked) {
    const name = norm(show.name);
    if (!name) continue;
    if (wanted.some((candidate) => {
      if (name.startsWith(candidate) || candidate.startsWith(name)) {
        return Math.abs(name.length - candidate.length) <= 14;
      }
      return false;
    })) return show;
  }

  const only = ranked[0];
  return ranked.length === 1 && only.score >= 0.7 ? only.show : null;
}

/** "Episode 8" é placeholder de episódio sem título: não serve. */
function usableName(name) {
  const text = String(name || '').trim();
  if (!text) return false;
  return !/^episode\s*\d+$/i.test(text);
}

function collect(show) {
  const seasons = {};
  const list = Array.isArray(show?._embedded?.episodes) ? show._embedded.episodes : [];

  for (const episode of list) {
    const season = Number(episode?.season);
    const number = Number(episode?.number);
    const name = String(episode?.name || '').trim();
    if (!Number.isInteger(season) || season < 0) continue;
    if (!Number.isInteger(number) || number < 1) continue;
    if (!usableName(name)) continue;

    if (!seasons[season]) seasons[season] = {};
    if (!seasons[season][number]) seasons[season][number] = name;
  }

  return seasons;
}

/**
 * Devolve { "2": { "7": "Beyond Tenacity" } } para o anime.
 * `candidates` são os títulos usados na busca (romaji, inglês, nativo).
 */
export async function seasonTitles(anilistId, candidates) {
  const cached = readCache(anilistId);
  if (cached) return cached.seasons || {};

  if (inflight.has(anilistId)) return inflight.get(anilistId);

  const task = (async () => {
    try {
      const titles = candidates.map((value) => String(value || '').trim()).filter(Boolean);

      for (const title of titles) {
        const search = await getJson(`${BASE}/search/shows?q=${encodeURIComponent(title)}`);
        const show = pickShow(Array.isArray(search) ? search : [], titles);
        if (!show) continue;

        const full = await getJson(`${BASE}/shows/${show.id}?embed=episodes`);
        const seasons = collect(full);
        await writeCache(anilistId, { showId: show.id, showName: show.name, seasons });
        return seasons;
      }

      await writeCache(anilistId, { showId: null, showName: null, seasons: {} });
      return {};
    } catch (err) {
      console.error('[tvmaze] falha:', err.message);
      return {};
    } finally {
      inflight.delete(anilistId);
    }
  })();

  inflight.set(anilistId, task);
  return task;
}
