import fs from 'node:fs/promises';
import path from 'node:path';
import { home as anilistHome } from './anilist.js';
import { home as kitsuHome } from './kitsu.js';

const TTL = 60 * 60 * 1000;
const CACHE_DIR = path.join(process.cwd(), 'data');
const CACHE_FILE = path.join(CACHE_DIR, 'home-cache.json');

let memory = null;
let lastGood = null;
let diskLoaded = false;

async function loadDisk() {
  if (diskLoaded) return;
  diskLoaded = true;

  try {
    const raw = await fs.readFile(CACHE_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed?.value?.sections?.length) {
      lastGood = parsed.value;
      memory = { at: Number(parsed.at) || 0, value: parsed.value };
    }
  } catch {
    /* primeira execução sem cache */
  }
}

async function persist(value) {
  try {
    await fs.mkdir(CACHE_DIR, { recursive: true });
    await fs.writeFile(CACHE_FILE, JSON.stringify({ at: Date.now(), value }));
  } catch (err) {
    console.error('[catalog] falha ao gravar cache:', err.message);
  }
}

/**
 * Home com dois provedores e cache em disco.
 * AniList primeiro (dados melhores); Kitsu quando o AniList limita por IP.
 * Se os dois falharem, serve o último catálogo bom.
 */
export async function home() {
  await loadDisk();

  if (memory && Date.now() - memory.at < TTL) return memory.value;

  const providers = [
    ['anilist', anilistHome],
    ['kitsu', kitsuHome],
  ].filter(([name]) => !process.env.CATALOG_PROVIDER || process.env.CATALOG_PROVIDER === name);

  const errors = [];

  for (const [name, provider] of providers) {
    try {
      const value = await provider();
      value.source = name;
      value.updatedAt = Date.now();

      memory = { at: Date.now(), value };
      lastGood = value;
      persist(value);
      return value;
    } catch (err) {
      errors.push(`${name}: ${err.message}`);
      console.error(`[catalog] ${name} falhou:`, err.message);
    }
  }

  if (lastGood) {
    return { ...lastGood, source: 'cache', stale: true };
  }

  throw new Error(`catálogo indisponível (${errors.join(' | ')})`);
}

export { animeById } from './anilist.js';
