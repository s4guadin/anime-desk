// Varre o catálogo do AnimeFire e regenera shared/decades-data.js
// (fileiras por década da home). Uso: npm run decades
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDecadeCards, DECADE_CONFIG } from '../shared/decades.js';

const API = (process.env.ANIMEFIRE_API || 'https://api.animefire.one').replace(/\/+$/, '');
const SITE = (process.env.ANIMEFIRE_SITE || 'https://animefire.one').replace(/\/+$/, '');
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outFile = path.join(root, 'shared', 'decades-data.js');
const CONCURRENCY = 8;

async function getJson(pathname, { retries = 3 } = {}) {
  const url = `${API}${pathname}`;
  let lastErr;
  for (let attempt = 0; attempt < retries; attempt += 1) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': UA, Accept: 'application/json', Origin: SITE, Referer: `${SITE}/` },
        signal: AbortSignal.timeout(20_000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status} em ${pathname}`);
      return await res.json();
    } catch (err) {
      lastErr = err;
      if (attempt < retries - 1) await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
    }
  }
  throw lastErr;
}

console.log(`Varrendo ${API}/animes ...`);
const first = await getJson('/animes?page=1&v=3');
const lastPage = Number(first?.meta?.last_page) || 1;
const total = Number(first?.meta?.total) || 0;
console.log(`Catálogo: ${total} títulos em ${lastPage} páginas`);

const cards = new Map();
for (const card of first?.data || []) if (card?.id) cards.set(card.id, card);

let cursor = 2;
async function worker() {
  while (cursor <= lastPage) {
    const page = cursor;
    cursor += 1;
    const json = await getJson(`/animes?page=${page}&v=3`);
    for (const card of json?.data || []) {
      if (card?.id && !cards.has(card.id)) cards.set(card.id, card);
    }
    if (page % 20 === 0 || page === lastPage) console.log(`  página ${page}/${lastPage}`);
  }
}
await Promise.all(Array.from({ length: CONCURRENCY }, worker));

const all = [...cards.values()];
const byDecade = buildDecadeCards(all);

for (const config of DECADE_CONFIG) {
  console.log(`  ${config.key}: ${byDecade[config.key].length}/${config.limit} (${config.sub})`);
}

const payload = `// Gerado por scripts/build-decades.mjs — não editar à mão.
// Snapshot do catálogo do AnimeFire para as fileiras por década da home.
// Regenerar: npm run decades

export const DECADES_SNAPSHOT_AT = ${JSON.stringify(new Date().toISOString().slice(0, 10))};

export const DECADE_CARDS = ${JSON.stringify(byDecade, null, 2)};
`;

await writeFile(outFile, payload, 'utf8');
console.log(`Escrito ${path.relative(root, outFile)} (${Buffer.byteLength(payload)} bytes)`);
