import {
  ML_PREFIX,
  createMangaLivre,
  isMlRef,
  stripMlPrefix,
} from '../shared/mangalivre-core.js';

/**
 * Manga Livre (mangalivre.blog) - host de mangás, lado Node/Express.
 * A lógica (REST do WordPress + HTML da ficha/capítulo) mora em
 * `shared/mangalivre-core.js`, a mesma usada pelo Worker.
 */
const provider = createMangaLivre({
  site: process.env.MANGALIVRE_SITE,
});

export const host = provider.host;
export { ML_PREFIX, isMlRef, stripMlPrefix };
export const safeWorkRef = provider.safeWorkRef;
export const safeChapterId = provider.safeChapterId;
export const list = provider.list;
export const work = provider.work;
export const chapter = provider.chapter;
