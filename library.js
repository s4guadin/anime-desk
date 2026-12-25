/**
 * AnimeDeskLibrary — favoritos e progresso de episódios no localStorage.
 *
 * Sem conta de usuário: tudo mora no navegador.
 *   anime-desk-favorites        [{ id, title, cover, year, status, audio, addedAt }]
 *   anime-desk-progress         [{ animeId, animeTitle, cover, episodeId, season,
 *                                  number, episodeTitle, audio, currentTime,
 *                                  duration, updatedAt }]  (um registro por anime)
 *   anime-desk-manga-favorites  [{ id, slug, title, cover, year, status, type,
 *                                  nsfw, addedAt }]
 *   anime-desk-manga-progress   [{ workId, slug, title, cover, chapterId, number,
 *                                  chapterLabel, nsfw, page, pageRatio, scrollRatio,
 *                                  updatedAt }]  (um por obra; posição no capítulo)
 *
 * Script clássico (sem módulo): expõe `window.AnimeDeskLibrary`.
 */
(function (root) {
  'use strict';

  const FAVORITES_KEY = 'anime-desk-favorites';
  const PROGRESS_KEY = 'anime-desk-progress';
  const MANGA_FAVORITES_KEY = 'anime-desk-manga-favorites';
  const MANGA_PROGRESS_KEY = 'anime-desk-manga-progress';
  const MAX_FAVORITES = 200;
  const MAX_PROGRESS = 60;
  const MIN_RESUME_SECONDS = 10;
  const END_GUARD_SECONDS = 5;

  function storage() {
    try {
      return root.localStorage || null;
    } catch {
      return null;
    }
  }

  function readList(key) {
    const store = storage();
    if (!store) return [];
    try {
      const raw = store.getItem(key);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function writeList(key, list) {
    const store = storage();
    if (!store) return false;
    try {
      store.setItem(key, JSON.stringify(list));
      return true;
    } catch {
      return false;
    }
  }

  function text(value) {
    return String(value ?? '').trim();
  }

  function num(value) {
    const n = Number(value);
    return Number.isFinite(n) ? n : 0;
  }

  /* ---------- favoritos ---------- */

  function cleanFavorite(item) {
    if (!item || !text(item.id)) return null;
    const year = Number(item.year);
    return {
      id: text(item.id),
      title: text(item.title) || text(item.id),
      cover: text(item.cover),
      year: Number.isInteger(year) && year > 1900 ? year : null,
      status: text(item.status),
      audio: text(item.audio),
      addedAt: num(item.addedAt) || Date.now(),
    };
  }

  function getFavorites() {
    return readList(FAVORITES_KEY)
      .map(cleanFavorite)
      .filter(Boolean)
      .sort((a, b) => b.addedAt - a.addedAt);
  }

  function isFavorite(id) {
    const key = text(id);
    if (!key) return false;
    return readList(FAVORITES_KEY).some((item) => item && text(item.id) === key);
  }

  /** Alterna o favorito e devolve o novo estado (true = favoritado). */
  function toggleFavorite(anime) {
    const clean = cleanFavorite(anime);
    if (!clean) return false;

    const list = getFavorites();
    const exists = list.some((item) => item.id === clean.id);
    if (exists) {
      writeList(FAVORITES_KEY, list.filter((item) => item.id !== clean.id));
      return false;
    }

    clean.addedAt = Date.now();
    list.unshift(clean);
    writeList(FAVORITES_KEY, list.slice(0, MAX_FAVORITES));
    return true;
  }

  function removeFavorite(id) {
    const key = text(id);
    const list = getFavorites().filter((item) => item.id !== key);
    writeList(FAVORITES_KEY, list);
    return list;
  }

  /* ---------- continuar assistindo ---------- */

  function cleanProgress(entry) {
    if (!entry) return null;
    const animeId = text(entry.animeId);
    const episodeId = text(entry.episodeId);
    if (!animeId || !episodeId) return null;

    const duration = Math.max(0, num(entry.duration));
    const currentTime = Math.max(0, num(entry.currentTime));

    return {
      animeId,
      animeTitle: text(entry.animeTitle),
      cover: text(entry.cover),
      episodeId,
      season: Math.max(1, Math.trunc(num(entry.season) || 1)),
      number: Math.max(0, Math.trunc(num(entry.number))),
      episodeTitle: text(entry.episodeTitle),
      audio: text(entry.audio),
      currentTime: duration > 0 ? Math.min(currentTime, duration) : currentTime,
      duration,
      updatedAt: num(entry.updatedAt) || Date.now(),
    };
  }

  /** Todos os registros, mais recente primeiro. */
  function getAllProgress() {
    return readList(PROGRESS_KEY)
      .map(cleanProgress)
      .filter(Boolean)
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  function getProgress(animeId) {
    const key = text(animeId);
    if (!key) return null;
    return getAllProgress().find((item) => item.animeId === key) || null;
  }

  /** Um registro por anime; grava e move o anime para o topo. */
  function saveProgress(entry) {
    const clean = cleanProgress(entry);
    if (!clean) return null;
    clean.updatedAt = Date.now();

    const list = getAllProgress().filter((item) => item.animeId !== clean.animeId);
    list.unshift(clean);
    writeList(PROGRESS_KEY, list.slice(0, MAX_PROGRESS));
    return clean;
  }

  function clearProgress(animeId) {
    const key = text(animeId);
    const list = getAllProgress().filter((item) => item.animeId !== key);
    writeList(PROGRESS_KEY, list);
    return list;
  }

  /** Segundos para retomar, ou 0 quando é melhor começar do início. */
  function resumeTime(record) {
    if (!record) return 0;
    const t = num(record.currentTime);
    const d = num(record.duration);
    if (t < MIN_RESUME_SECONDS) return 0;
    if (d > 0 && t > d - END_GUARD_SECONDS) return 0;
    return t;
  }

  function progressPercent(record) {
    if (!record) return 0;
    const d = num(record.duration);
    const t = num(record.currentTime);
    if (d <= 0 || t <= 0) return 0;
    return Math.max(0, Math.min(100, Math.round((t / d) * 100)));
  }

  function formatClock(seconds) {
    const total = Math.max(0, Math.floor(num(seconds)));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    const ss = String(s).padStart(2, '0');
    if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${ss}`;
    return `${m}:${ss}`;
  }

  /* ---------- mangás: favoritos ---------- */

  function cleanMangaFavorite(item) {
    if (!item || !text(item.id)) return null;
    const year = Number(item.year);
    return {
      id: text(item.id),
      slug: text(item.slug),
      title: text(item.title) || text(item.id),
      cover: text(item.cover),
      year: Number.isInteger(year) && year > 1900 ? year : null,
      status: text(item.status),
      type: text(item.type),
      nsfw: Boolean(item.nsfw),
      addedAt: num(item.addedAt) || Date.now(),
    };
  }

  function getMangaFavorites() {
    return readList(MANGA_FAVORITES_KEY)
      .map(cleanMangaFavorite)
      .filter(Boolean)
      .sort((a, b) => b.addedAt - a.addedAt);
  }

  function isMangaFavorite(id) {
    const key = text(id);
    if (!key) return false;
    return readList(MANGA_FAVORITES_KEY).some((item) => item && text(item.id) === key);
  }

  /** Alterna o favorito do mangá e devolve o novo estado (true = favoritado). */
  function toggleMangaFavorite(item) {
    const clean = cleanMangaFavorite(item);
    if (!clean) return false;

    const list = getMangaFavorites();
    if (list.some((entry) => entry.id === clean.id)) {
      writeList(MANGA_FAVORITES_KEY, list.filter((entry) => entry.id !== clean.id));
      return false;
    }

    clean.addedAt = Date.now();
    list.unshift(clean);
    writeList(MANGA_FAVORITES_KEY, list.slice(0, MAX_FAVORITES));
    return true;
  }

  function removeMangaFavorite(id) {
    const key = text(id);
    const list = getMangaFavorites().filter((item) => item.id !== key);
    writeList(MANGA_FAVORITES_KEY, list);
    return list;
  }

  /* ---------- mangás: continuar lendo (um registro por obra) ---------- */

  function cleanMangaProgress(entry) {
    if (!entry) return null;
    const workId = text(entry.workId);
    const chapterId = text(entry.chapterId);
    if (!workId || !chapterId) return null;

    return {
      workId,
      slug: text(entry.slug),
      title: text(entry.title),
      cover: text(entry.cover),
      chapterId,
      number: Math.max(0, Math.trunc(num(entry.number))),
      chapterLabel: text(entry.chapterLabel),
      nsfw: Boolean(entry.nsfw),
      // posição de leitura: página (índice 0-based), fração dentro dela e
      // fração total da rolagem (novels e fallback)
      page: Math.max(0, Math.trunc(num(entry.page))),
      pageRatio: Math.min(1, Math.max(0, num(entry.pageRatio))),
      scrollRatio: Math.min(1, Math.max(0, num(entry.scrollRatio))),
      updatedAt: num(entry.updatedAt) || Date.now(),
    };
  }

  function getAllMangaProgress() {
    return readList(MANGA_PROGRESS_KEY)
      .map(cleanMangaProgress)
      .filter(Boolean)
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  function getMangaProgress(workId) {
    const key = text(workId);
    if (!key) return null;
    return getAllMangaProgress().find((item) => item.workId === key) || null;
  }

  function saveMangaProgress(entry) {
    const clean = cleanMangaProgress(entry);
    if (!clean) return null;
    clean.updatedAt = Date.now();

    const list = getAllMangaProgress().filter((item) => item.workId !== clean.workId);
    list.unshift(clean);
    writeList(MANGA_PROGRESS_KEY, list.slice(0, MAX_PROGRESS));
    return clean;
  }

  function clearMangaProgress(workId) {
    const key = text(workId);
    const list = getAllMangaProgress().filter((item) => item.workId !== key);
    writeList(MANGA_PROGRESS_KEY, list);
    return list;
  }

  const api = Object.freeze({
    FAVORITES_KEY,
    PROGRESS_KEY,
    MANGA_FAVORITES_KEY,
    MANGA_PROGRESS_KEY,
    MAX_FAVORITES,
    MAX_PROGRESS,
    MIN_RESUME_SECONDS,
    END_GUARD_SECONDS,
    getFavorites,
    isFavorite,
    toggleFavorite,
    removeFavorite,
    getAllProgress,
    getProgress,
    saveProgress,
    clearProgress,
    resumeTime,
    progressPercent,
    formatClock,
    getMangaFavorites,
    isMangaFavorite,
    toggleMangaFavorite,
    removeMangaFavorite,
    getAllMangaProgress,
    getMangaProgress,
    saveMangaProgress,
    clearMangaProgress,
  });

  root.AnimeDeskLibrary = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
