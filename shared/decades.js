/**
 * Fileiras por década para a home (ex.: "Animes dos anos 2000").
 *
 * A API do AnimeFire não filtra nem ordena por ano (`/animes` só aceita
 * `genre`, `audio`, `q` e `page`), então o catálogo é varrido por
 * `scripts/build-decades.mjs` e o resultado fica em `decades-data.js`
 * (estático, regenerado com `npm run decades`). Aqui vive a seleção pura:
 * filtro por década, ordenação e corte por fileira.
 */

export const DECADE_CONFIG = [
  { key: 'decade-2000', title: 'Animes dos anos 2000', sub: '2000–2009', from: 2000, to: 2009, limit: 40 },
  { key: 'decade-2010', title: 'Animes dos anos 2010', sub: '2010–2019', from: 2010, to: 2019, limit: 40 },
  { key: 'decade-1990', title: 'Animes dos anos 90', sub: '1990–1999', from: 1990, to: 1999, limit: 36 },
  { key: 'decade-1980', title: 'Animes dos anos 80', sub: '1980–1989', from: 1980, to: 1989, limit: 36 },
  { key: 'decade-classic', title: 'Clássicos dos anos 60 e 70', sub: '1960–1979', from: 1960, to: 1979, limit: 20 },
];

/** Card enxuto para o dataset estático (sem srcset, que só infla o payload). */
export function compactCard(card) {
  if (!card || !card.id) return null;
  return {
    id: card.id,
    titles: card.titles || {},
    audio: card.audio || '',
    poster_src: card.poster_src || '',
    status: card.status || '',
    published_at: card.published_at || '',
    last_episode_at: card.last_episode_at || null,
    most_liked: Boolean(card.most_liked),
  };
}

export function decadeYear(card) {
  const year = Number(String(card?.published_at || '').slice(0, 4));
  return Number.isInteger(year) && year >= 1950 ? year : null;
}

function scoreTitle(card) {
  const titles = card.titles || {};
  return String(titles.BR || titles.US || titles.JP || card.id || '').toLowerCase();
}

/**
 * Seleciona os cards de uma década: mais curtidos primeiro, depois atividade
 * recente, depois título; sem duplicar id; corta em `limit`.
 */
export function selectDecadeCards(cards, config) {
  const seen = new Set();
  const picked = [];

  for (const raw of cards || []) {
    const card = compactCard(raw);
    if (!card || seen.has(card.id)) continue;
    const year = decadeYear(card);
    if (year === null || year < config.from || year > config.to) continue;
    seen.add(card.id);
    picked.push(card);
  }

  picked.sort((a, b) => {
    if (Boolean(b.most_liked) !== Boolean(a.most_liked)) return Number(Boolean(b.most_liked)) - Number(Boolean(a.most_liked));
    const activity = String(b.last_episode_at || '').localeCompare(String(a.last_episode_at || ''));
    if (activity !== 0) return activity;
    return scoreTitle(a).localeCompare(scoreTitle(b));
  });

  return picked.slice(0, config.limit);
}

/** Mapa `{ [key]: card[] }` para todas as décadas configuradas. */
export function buildDecadeCards(cards) {
  const out = {};
  for (const config of DECADE_CONFIG) {
    out[config.key] = selectDecadeCards(cards, config);
  }
  return out;
}
