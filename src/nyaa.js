import * as cheerio from 'cheerio';

const BASE = process.env.NYAA_BASE || 'https://nyaa.si';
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

/**
 * Busca torrents no nyaa.si e devolve JSON normalizado.
 *
 * category:
 *   1_2 = Anime (traduzido / legendado em inglês)
 *   1_1 = Anime (raw japonês)
 *   0_0 = todas as categorias
 */
export async function search(q, { page = 1, category = '1_2', sort = 'seeders' } = {}) {
  const key = `${category}|${sort}|${page}|${q}`;
  const hit = cached(key);
  if (hit) return hit;

  const url =
    `${BASE}/?f=0&c=${encodeURIComponent(category)}` +
    `&q=${encodeURIComponent(q)}` +
    `&s=${encodeURIComponent(sort)}&o=desc&p=${encodeURIComponent(page)}`;

  const res = await fetch(url, {
    headers: {
      'User-Agent': UA,
      Accept: 'text/html,application/xhtml+xml',
      'Accept-Language': 'en-US,en;q=0.8',
    },
    redirect: 'follow',
    signal: AbortSignal.timeout(20_000),
  });

  if (!res.ok) throw new Error(`nyaa.si respondeu HTTP ${res.status}`);

  const html = await res.text();
  const $ = cheerio.load(html);
  const results = [];

  $('table.torrent-list tbody tr').each((_, tr) => {
    const row = $(tr);
    const tds = row.find('td');
    if (tds.length < 8) return;

    // A primeira âncora da célula de título é o link de comentários; ignorar.
    const view = row
      .find('td:nth-child(2) a[href^="/view/"]')
      .not('.comments')
      .filter((_, a) => !String($(a).attr('href')).includes('#'))
      .first();
    const magnet = row.find('a[href^="magnet:"]').first().attr('href') || '';
    const id = (view.attr('href') || '').replace('/view/', '');
    const title = (view.attr('title') || view.text() || '').trim();

    if (!id || !magnet || !title) return;

    results.push({
      id,
      title,
      magnet,
      size: tds.eq(3).text().trim(),
      date: tds.eq(4).text().trim(),
      seeders: parseInt(tds.eq(5).text().trim(), 10) || 0,
      leechers: parseInt(tds.eq(6).text().trim(), 10) || 0,
      completed: parseInt(tds.eq(7).text().trim(), 10) || 0,
      url: `${BASE}/view/${id}`,
    });
  });

  const out = { query: q, page, category, results };
  cache.set(key, { at: Date.now(), value: out });
  if (cache.size > 200) cache.delete(cache.keys().next().value);
  return out;
}
