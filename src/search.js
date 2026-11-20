import * as nyaa from './nyaa.js';
import * as animetosho from './animetosho.js';

/**
 * Busca em vários provedores ao mesmo tempo e devolve uma lista só.
 *
 * O nyaa continua sendo o principal (categorias, seeds, catálogo antigo); o Anime
 * Tosho entra junto e cobre quando o nyaa devolve 403/lista vazia. Resultados são
 * deduplicados por info hash, mantendo a ordem de prioridade dos provedores.
 *
 * `SEARCH_PROVIDERS=nyaa,animetosho` escolhe quais rodar.
 */

const PROVIDERS = { nyaa, animetosho };
const DEFAULT = 'nyaa,animetosho';
const MAX_PAGES = 6;
const SHORT_PAGE = 20;

export function enabledProviders() {
  const raw = String(process.env.SEARCH_PROVIDERS || DEFAULT);
  return raw
    .split(',')
    .map((name) => name.trim().toLowerCase())
    .filter((name) => PROVIDERS[name]);
}

/** Percorre as páginas do provedor até o limite ou até uma página curta. */
async function runProvider(name, q, options) {
  const pages = Math.min(MAX_PAGES, Math.max(1, Number(options.pages) || 1));
  const first = Math.max(1, Number(options.page) || 1);
  const collected = [];

  for (let index = 0; index < pages; index += 1) {
    const page = first + index;
    const out = await PROVIDERS[name].search(q, { ...options, page });
    const results = Array.isArray(out?.results) ? out.results : [];
    collected.push(...results);
    if (results.length < SHORT_PAGE) break;
  }

  return collected;
}

/** btih em base32 ou hex -> hex minúsculo, 40 caracteres. */
export function infoHashOf(magnet) {
  const match = /xt=urn:btih:([a-z2-7]{32}|[a-f0-9]{40})/i.exec(String(magnet || ''));
  if (!match) return '';

  const raw = match[1];
  if (raw.length === 40) return raw.toLowerCase();

  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const char of raw.toUpperCase()) {
    const value = alphabet.indexOf(char);
    if (value < 0) return '';
    bits += value.toString(2).padStart(5, '0');
  }

  let hex = '';
  for (let index = 0; index + 4 <= bits.length; index += 4) {
    hex += parseInt(bits.slice(index, index + 4), 2).toString(16);
  }
  return hex.length === 40 ? hex : '';
}

export async function search(q, options = {}) {
  const names = enabledProviders();
  if (!names.length) throw new Error('nenhum provedor de busca habilitado');

  const settled = await Promise.allSettled(
    names.map((name) => runProvider(name, q, options)),
  );

  const seen = new Set();
  const results = [];
  const errors = [];

  settled.forEach((outcome, index) => {
    const name = names[index];

    if (outcome.status === 'rejected') {
      errors.push(`${name}: ${outcome.reason?.message || outcome.reason}`);
      return;
    }

    for (const item of outcome.value || []) {
      const hash = infoHashOf(item.magnet);
      const key = hash || `${name}:${item.id}:${item.title}`;
      if (seen.has(key)) continue;

      seen.add(key);
      results.push({ ...item, infoHash: hash, source: name });
    }
  });

  if (!results.length && errors.length) throw new Error(errors.join(' | '));

  results.sort((a, b) => (b.seeders - a.seeders) || String(b.date).localeCompare(String(a.date)));

  return {
    query: q,
    page: options.page || 1,
    pages: Math.min(MAX_PAGES, Math.max(1, Number(options.pages) || 1)),
    category: options.category || '1_2',
    providers: names,
    errors,
    results,
  };
}
