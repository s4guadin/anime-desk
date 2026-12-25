import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../public/library.js', import.meta.url), 'utf8');

function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(key, String(value));
    },
    removeItem(key) {
      map.delete(key);
    },
    snapshot() {
      return Object.fromEntries(map);
    },
  };
}

function loadLibrary(storage) {
  const sandbox = { console };
  if (storage !== undefined) sandbox.localStorage = storage;
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.runInNewContext(source, sandbox, { filename: 'library.js' });
  return sandbox.AnimeDeskLibrary;
}

/* ---------- favoritos ---------- */

test('toggleFavorite adiciona, lista e remove', () => {
  const lib = loadLibrary(memoryStorage());

  assert.equal(lib.isFavorite('a1'), false);
  assert.equal(lib.toggleFavorite({ id: 'a1', title: 'Anime 1', cover: 'c1.jpg', year: 2024, status: 'airing', audio: 'dublado' }), true);
  assert.equal(lib.isFavorite('a1'), true);
  assert.equal(lib.toggleFavorite({ id: 'a2', title: 'Anime 2', cover: 'c2.jpg' }), true);

  const favorites = lib.getFavorites();
  assert.equal(favorites.length, 2);
  assert.ok(favorites.some((item) => item.id === 'a1' && item.title === 'Anime 1' && item.year === 2024));
  assert.ok(favorites.some((item) => item.id === 'a2'));

  assert.equal(lib.toggleFavorite({ id: 'a1', title: 'Anime 1' }), false);
  assert.equal(lib.isFavorite('a1'), false);
  assert.equal(lib.getFavorites().length, 1);

  assert.equal(lib.removeFavorite('a2').length, 0);
  assert.equal(lib.getFavorites().length, 0);
});

test('toggleFavorite ignora entrada sem id', () => {
  const lib = loadLibrary(memoryStorage());
  assert.equal(lib.toggleFavorite(null), false);
  assert.equal(lib.toggleFavorite({}), false);
  assert.equal(lib.getFavorites().length, 0);
});

/* ---------- progresso ---------- */

test('saveProgress guarda um registro por anime e getProgress encontra pelo anime', () => {
  const lib = loadLibrary(memoryStorage());

  lib.saveProgress({
    animeId: 'a1', animeTitle: 'Anime 1', cover: 'c1.jpg',
    episodeId: 'e1', season: 1, number: 1, episodeTitle: 'Piloto',
    audio: 'dublado', currentTime: 300, duration: 1440,
  });
  assert.equal(lib.getAllProgress().length, 1);

  const rec = lib.getProgress('a1');
  assert.equal(rec.episodeId, 'e1');
  assert.equal(rec.currentTime, 300);
  assert.equal(rec.duration, 1440);
  assert.equal(rec.season, 1);
  assert.equal(rec.number, 1);

  lib.saveProgress({
    animeId: 'a1', animeTitle: 'Anime 1', cover: 'c1.jpg',
    episodeId: 'e2', season: 1, number: 2, episodeTitle: 'Dois',
    audio: 'dublado', currentTime: 120, duration: 1440,
  });
  assert.equal(lib.getAllProgress().length, 1, 'um registro por anime');
  assert.equal(lib.getProgress('a1').episodeId, 'e2');

  lib.saveProgress({ animeId: 'a2', episodeId: 'x1', currentTime: 60, duration: 600 });
  assert.equal(lib.getAllProgress().length, 2);

  lib.clearProgress('a1');
  assert.equal(lib.getProgress('a1'), null);
  assert.equal(lib.getAllProgress().length, 1);
});

test('saveProgress recusa entradas sem animeId ou episodeId', () => {
  const lib = loadLibrary(memoryStorage());
  assert.equal(lib.saveProgress(null), null);
  assert.equal(lib.saveProgress({ animeId: 'a1' }), null);
  assert.equal(lib.saveProgress({ episodeId: 'e1' }), null);
  assert.equal(lib.getAllProgress().length, 0);
});

test('progresso é limitado a MAX_PROGRESS, descartando o mais antigo', () => {
  const lib = loadLibrary(memoryStorage());
  assert.equal(lib.MAX_PROGRESS, 60);
  for (let i = 0; i < 65; i += 1) {
    lib.saveProgress({ animeId: `a${i}`, episodeId: `e${i}`, currentTime: 30, duration: 100 });
  }
  const all = lib.getAllProgress();
  assert.equal(all.length, 60);
  assert.equal(lib.getProgress('a0'), null);
  assert.ok(lib.getProgress('a64'));
});

test('resumeTime: mínimo de 10s, guarda de fim e clamp pelo duration', () => {
  const lib = loadLibrary(memoryStorage());

  assert.equal(lib.resumeTime(null), 0);
  assert.equal(lib.resumeTime({ currentTime: 5, duration: 1440 }), 0);
  assert.equal(lib.resumeTime({ currentTime: 10, duration: 1440 }), 10);
  assert.equal(lib.resumeTime({ currentTime: 1436, duration: 1440 }), 0, 'perto do fim começa do zero');
  assert.equal(lib.resumeTime({ currentTime: 300, duration: 0 }), 300);

  const clamped = lib.saveProgress({ animeId: 'a1', episodeId: 'e1', currentTime: 9999, duration: 100 });
  assert.equal(clamped.currentTime, 100);
});

test('progressPercent vai de 0 a 100 e tolera duration ausente', () => {
  const lib = loadLibrary(memoryStorage());
  assert.equal(lib.progressPercent(null), 0);
  assert.equal(lib.progressPercent({ currentTime: 0, duration: 0 }), 0);
  assert.equal(lib.progressPercent({ currentTime: 50, duration: 200 }), 25);
  assert.equal(lib.progressPercent({ currentTime: 500, duration: 200 }), 100);
});

test('formatClock formata mm:ss e h:mm:ss', () => {
  const lib = loadLibrary(memoryStorage());
  assert.equal(lib.formatClock(0), '0:00');
  assert.equal(lib.formatClock(9), '0:09');
  assert.equal(lib.formatClock(65), '1:05');
  assert.equal(lib.formatClock(600), '10:00');
  assert.equal(lib.formatClock(3600), '1:00:00');
  assert.equal(lib.formatClock(3725), '1:02:05');
  assert.equal(lib.formatClock(-5), '0:00');
});

/* ---------- resiliência do storage ---------- */

test('JSON corrompido vira lista vazia e a escrita seguinte recupera', () => {
  const storage = memoryStorage({ [loadLibrary(memoryStorage()).FAVORITES_KEY]: '{quebrado' });
  const lib = loadLibrary(storage);
  assert.equal(lib.getFavorites().length, 0);
  assert.equal(lib.toggleFavorite({ id: 'a1', title: 'Anime' }), true);
  assert.equal(lib.getFavorites().length, 1);
});

test('chave com objeto no lugar de array não derruba as funções', () => {
  const probe = loadLibrary(memoryStorage());
  const storage = memoryStorage({ [probe.PROGRESS_KEY]: JSON.stringify({ a: 1 }) });
  const lib = loadLibrary(storage);
  assert.equal(lib.getAllProgress().length, 0);
  assert.equal(lib.getProgress('a1'), null);
});

test('storage que lança erro não propaga exceção', () => {
  const broken = {
    getItem() { throw new Error('sem acesso'); },
    setItem() { throw new Error('sem acesso'); },
  };
  const lib = loadLibrary(broken);
  assert.equal(lib.getFavorites().length, 0);
  assert.equal(lib.toggleFavorite({ id: 'a1', title: 'Anime' }), true);
  assert.equal(lib.saveProgress({ animeId: 'a1', episodeId: 'e1', currentTime: 30, duration: 100 }).episodeId, 'e1');
  assert.equal(lib.getProgress('a1'), null);
});

test('sem localStorage as funções degradam sem lançar', () => {
  const lib = loadLibrary(undefined);
  assert.equal(lib.getFavorites().length, 0);
  assert.equal(lib.toggleFavorite({ id: 'a1' }), true);
  assert.equal(lib.getAllProgress().length, 0);
  assert.equal(lib.resumeTime({ currentTime: 30, duration: 100 }), 30);
});

/* ---------- mangás ---------- */

test('favoritos de mangá alternam, listam e removem', () => {
  const lib = loadLibrary(memoryStorage());
  assert.equal(lib.MANGA_FAVORITES_KEY, 'anime-desk-manga-favorites');
  assert.equal(lib.isMangaFavorite('m1'), false);

  assert.equal(lib.toggleMangaFavorite({ id: 'm1', slug: 'ok', title: 'Mangá 1', cover: 'c.webp', year: 2020, status: 'RELEASING', type: 'MANHWA' }), true);
  assert.equal(lib.isMangaFavorite('m1'), true);
  const favs = lib.getMangaFavorites();
  assert.equal(favs.length, 1);
  assert.equal(favs[0].slug, 'ok');
  assert.equal(favs[0].type, 'MANHWA');
  assert.equal(favs[0].year, 2020);

  assert.equal(lib.toggleMangaFavorite({ id: 'm1', title: 'Mangá 1' }), false);
  assert.equal(lib.getMangaFavorites().length, 0);

  assert.equal(lib.toggleMangaFavorite({ id: 'm2' }), true);
  assert.equal(lib.removeMangaFavorite('m2').length, 0);
  assert.equal(lib.toggleMangaFavorite(null), false);
});

test('favorito e progresso de mangá guardam o selo nsfw', () => {
  const lib = loadLibrary(memoryStorage());
  lib.toggleMangaFavorite({ id: 'm9', slug: 'adulto', title: 'Adulto', nsfw: true });
  lib.toggleMangaFavorite({ id: 'm10', slug: 'safe', title: 'Safe' });
  const favs = lib.getMangaFavorites();
  assert.equal(favs.find((item) => item.id === 'm9').nsfw, true);
  assert.equal(favs.find((item) => item.id === 'm10').nsfw, false);

  lib.saveMangaProgress({ workId: 'w9', slug: 'adulto', title: 'Adulto', chapterId: 'c1', number: 1, nsfw: true });
  lib.saveMangaProgress({ workId: 'w10', slug: 'safe', title: 'Safe', chapterId: 'c2', number: 2 });
  assert.equal(lib.getMangaProgress('w9').nsfw, true);
  assert.equal(lib.getMangaProgress('w10').nsfw, false);
});

test('progresso de mangá: um registro por obra, exige workId e chapterId', () => {
  const lib = loadLibrary(memoryStorage());
  assert.equal(lib.MANGA_PROGRESS_KEY, 'anime-desk-manga-progress');
  assert.equal(lib.saveMangaProgress({ workId: 'w1' }), null);
  assert.equal(lib.saveMangaProgress({ chapterId: 'c1' }), null);

  lib.saveMangaProgress({ workId: 'w1', slug: 'ok', title: 'Mangá', cover: 'c.webp', chapterId: 'c1', number: 1 });
  lib.saveMangaProgress({ workId: 'w1', slug: 'ok', title: 'Mangá', cover: 'c.webp', chapterId: 'c2', number: 2, chapterLabel: 'Extra' });
  assert.equal(lib.getAllMangaProgress().length, 1, 'um registro por obra');

  const rec = lib.getMangaProgress('w1');
  assert.equal(rec.chapterId, 'c2');
  assert.equal(rec.number, 2);
  assert.equal(rec.chapterLabel, 'Extra');

  lib.saveMangaProgress({ workId: 'w2', chapterId: 'c9', number: 3 });
  assert.equal(lib.getAllMangaProgress().length, 2);
  assert.equal(lib.getAllMangaProgress()[0].workId, 'w2', 'mais recente primeiro');

  lib.clearMangaProgress('w1');
  assert.equal(lib.getMangaProgress('w1'), null);
  assert.equal(lib.getAllMangaProgress().length, 1);
});

test('progresso de mangá guarda a posição exata (página, fração e rolagem) com limites', () => {
  const lib = loadLibrary(memoryStorage());
  lib.saveMangaProgress({
    workId: 'w1', slug: 'ok', title: 'Mangá', chapterId: 'c1', number: 1,
    page: 7, pageRatio: 0.35, scrollRatio: 0.42,
  });
  const rec = lib.getMangaProgress('w1');
  assert.equal(rec.page, 7);
  assert.equal(rec.pageRatio, 0.35);
  assert.equal(rec.scrollRatio, 0.42);

  // valores fora da faixa são limitados; lixo vira 0
  lib.saveMangaProgress({
    workId: 'w1', chapterId: 'c1', number: 1,
    page: -3, pageRatio: 3, scrollRatio: -1,
  });
  const clamped = lib.getMangaProgress('w1');
  assert.equal(clamped.page, 0);
  assert.equal(clamped.pageRatio, 1);
  assert.equal(clamped.scrollRatio, 0);

  lib.saveMangaProgress({ workId: 'w1', chapterId: 'c1', number: 1, page: 'x', pageRatio: 'y', scrollRatio: null });
  const zeroed = lib.getMangaProgress('w1');
  assert.equal(zeroed.page, 0);
  assert.equal(zeroed.pageRatio, 0);
  assert.equal(zeroed.scrollRatio, 0);

  // registro antigo (sem os campos) continua válido
  const storage = memoryStorage({
    [lib.MANGA_PROGRESS_KEY]: JSON.stringify([{ workId: 'w0', title: 'Antigo', chapterId: 'c0', number: 1 }]),
  });
  const old = loadLibrary(storage).getMangaProgress('w0');
  assert.equal(old.page, 0);
  assert.equal(old.pageRatio, 0);
  assert.equal(old.scrollRatio, 0);
});
