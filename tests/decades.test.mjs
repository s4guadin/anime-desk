import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DECADE_CONFIG,
  buildDecadeCards,
  compactCard,
  decadeYear,
  selectDecadeCards,
} from '../shared/decades.js';
import { DECADE_CARDS, DECADES_SNAPSHOT_AT } from '../shared/decades-data.js';

function card(id, year, extra = {}) {
  return {
    id,
    titles: { BR: `Anime ${id}` },
    audio: 'Dublado',
    poster_src: `${id}.jpg`,
    poster_srcset: `${id}-small.jpg 185w`,
    status: 'completed',
    published_at: `${year}-04-02`,
    last_episode_at: `${year}-06-01`,
    most_liked: false,
    ...extra,
  };
}

test('compactCard enxuga e recusa entrada sem id', () => {
  const out = compactCard(card('a1', 2005, { most_liked: true }));
  assert.equal(out.id, 'a1');
  assert.equal(out.poster_src, 'a1.jpg');
  assert.equal(out.most_liked, true);
  assert.equal('poster_srcset' in out, false);
  assert.equal(compactCard(null), null);
  assert.equal(compactCard({}), null);
});

test('decadeYear lê o ano de published_at', () => {
  assert.equal(decadeYear({ published_at: '2004-10-05' }), 2004);
  assert.equal(decadeYear({ published_at: '1800-01-01' }), null);
  assert.equal(decadeYear({}), null);
});

test('selectDecadeCards filtra pela década, ordena e corta no limite', () => {
  const config = DECADE_CONFIG.find((entry) => entry.key === 'decade-2000');
  const cards = [
    card('old', 1999),
    card('b', 2005, { last_episode_at: '2006-01-01' }),
    card('liked', 2003, { most_liked: true, last_episode_at: '2004-01-01' }),
    card('a', 2008, { last_episode_at: '2009-01-01' }),
    card('future', 2010),
    card('dupe', 2004),
    { ...card('dupe', 2004), titles: { BR: 'Duplicado' } },
    { id: 'bad-year', titles: { BR: 'Sem ano' }, published_at: '' },
  ];

  const picked = selectDecadeCards(cards, { ...config, limit: 3 });
  assert.deepEqual(picked.map((item) => item.id), ['liked', 'a', 'b']);

  const ids = new Set(picked.map((item) => item.id));
  assert.equal(ids.size, 3);
  assert.ok(picked.every((item) => !('poster_srcset' in item)));
  assert.ok(picked.every((item) => item.published_at.startsWith('200') && Number(item.published_at.slice(0, 4)) <= 2009));
});

test('buildDecadeCards devolve todas as chaves configuradas', () => {
  const rows = buildDecadeCards([card('a', 2001), card('b', 1994), card('c', 1988), card('d', 1975)]);
  for (const config of DECADE_CONFIG) {
    assert.ok(Array.isArray(rows[config.key]), `chave ${config.key}`);
  }
  assert.equal(rows['decade-2000'][0].id, 'a');
  assert.equal(rows['decade-1990'][0].id, 'b');
  assert.equal(rows['decade-1980'][0].id, 'c');
  assert.equal(rows['decade-classic'][0].id, 'd');
  assert.equal(rows['decade-2010'].length, 0);
});

test('dataset gerado (shared/decades-data.js) é coerente com a configuração', () => {
  assert.match(DECADES_SNAPSHOT_AT, /^\d{4}-\d{2}-\d{2}$/);

  for (const config of DECADE_CONFIG) {
    const list = DECADE_CARDS[config.key];
    assert.ok(Array.isArray(list), `dataset tem ${config.key}`);
    assert.ok(list.length > 0 && list.length <= config.limit, `${config.key} respeita o limite`);

    const ids = new Set();
    for (const item of list) {
      assert.ok(item.id && !ids.has(item.id), 'ids únicos');
      ids.add(item.id);
      const year = decadeYear(item);
      assert.ok(year !== null && year >= config.from && year <= config.to, `${item.id} dentro de ${config.from}-${config.to}`);
      assert.equal('poster_srcset' in item, false);
    }
  }

  assert.equal(DECADE_CARDS['decade-classic'].length, 15, 'base de 1960–1979 tem 15 títulos hoje');
});
