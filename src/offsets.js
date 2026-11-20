import fs from 'node:fs';
import path from 'node:path';

/**
 * `season-offsets.json` na raiz: mapa opcional de temporada -> episódio absoluto
 * para séries contínuas, onde o tracker numera por temporada e a fonte numera a
 * série inteira.
 *
 *   { "21": { "23": 1071 } }
 *
 * Lê: AniList id 21, temporada 23 começa no episódio absoluto 1071.
 * Sem o mapa, o código tenta a numeração direta e depois o deslocamento pelo
 * tamanho da lista; se nada casar, a linha mostra o nome do release.
 */

const FILE = path.join(process.cwd(), 'season-offsets.json');

let loadedAt = 0;
let data = {};

function load() {
  try {
    const stat = fs.statSync(FILE);
    if (stat.mtimeMs === loadedAt) return;
    const raw = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    data = raw && typeof raw === 'object' ? raw : {};
    loadedAt = stat.mtimeMs;
  } catch {
    data = {};
    loadedAt = 0;
  }
}

export function seasonOffsets(anilistId) {
  load();

  const entry = data?.[String(anilistId)];
  if (!entry || typeof entry !== 'object') return {};

  const out = {};
  for (const [season, start] of Object.entries(entry)) {
    const s = Number(season);
    const v = Number(start);
    if (Number.isInteger(s) && s > 0 && Number.isInteger(v) && v > 0) out[s] = v;
  }
  return out;
}
