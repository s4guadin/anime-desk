import * as cheerio from 'cheerio';

/**
 * Anime Tosho (animetosho.org): agregador de releases de anime. Publica o magnet
 * de cada entrada junto de seeders/leechers, tamanho e data, então serve como
 * segundo provedor de busca com os mesmos campos do nyaa.
 *
 * Não tem categoria própria: o parâmetro `category` do nyaa é ignorado aqui.
 */

const BASE = process.env.ANIMETOSHO_BASE || 'https://animetosho.org';
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

const TTL = 5 * 60 * 1000;
const cache = new Map();

function cached(key) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.value;
  cache.delete(key);
  return null;
}

function normalizeDate(raw) {
  const match = /(\d{2})\/(\d{2})\/(\d{4})\s+(\d{2}):(\d{2})/.exec(String(raw || ''));
  if (!match) return '';
  return `${match[3]}-${match[2]}-${match[1]} ${match[4]}:${match[5]}`;
}

export async function search(q, { page = 1 } = {}) {
  const key = `${page}|${q}`;
  const hit = cached(key);
  if (hit) return hit;

  const url =
    `${BASE}/search?q=${encodeURIComponent(q)}` + (page > 1 ? `&page=${encodeURIComponent(page)}` : '');

  const res = await fetch(url, {
    headers: {
      'User-Agent': UA,
      Accept: 'text/html,application/xhtml+xml',
      'Accept-Language': 'en-US,en;q=0.8',
    },
    redirect: 'follow',
    signal: AbortSignal.timeout(20_000),
  });

  if (!res.ok) throw new Error(`animetosho respondeu HTTP ${res.status}`);

  const $ = cheerio.load(await res.text());
  const results = [];

  $('.home_list_entry').each((_, node) => {
    const row = $(node);
    const link = row.find('.link a').first();
    const title = link.text().replace(/\s+/g, ' ').trim();
    const magnet = row.find('a[href^="magnet:"]').first().attr('href') || '';
    if (!title || !magnet) return;

    const view = link.attr('href') || '';
    const idMatch = /\.n(\d+)$/.exec(view);
    const counters = row.find('span[title^="Seeders"]').first().attr('title') || '';
    const seeders = /Seeders:\s*(\d+)/i.exec(counters);
    const leechers = /Leechers:\s*(\d+)/i.exec(counters);

    results.push({
      id: idMatch ? idMatch[1] : String(results.length + 1),
      title,
      magnet,
      size: row.find('.size').first().text().trim(),
      date: normalizeDate(row.find('.date').first().attr('title')),
      seeders: seeders ? Number(seeders[1]) : 0,
      leechers: leechers ? Number(leechers[1]) : 0,
      completed: 0,
      url: view || url,
    });
  });

  const out = { query: q, page, results };
  cache.set(key, { at: Date.now(), value: out });
  if (cache.size > 200) cache.delete(cache.keys().next().value);
  return out;
}
