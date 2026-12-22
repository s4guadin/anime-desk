const $ = (selector) => document.querySelector(selector);

const els = {
  hero: $('#hero'),
  genreBar: $('#genre-bar'),
  rows: $('#rows'),
  homeStatus: $('#home-status'),
  homeView: $('#home-view'),
  browseView: $('#browse-view'),
  backBtn: $('#back-btn'),
  animeHead: $('#anime-head'),
  browseForm: $('#browse-form'),
  browseQ: $('#browse-q'),
  browseCat: $('#browse-cat'),
  filters: $('#filters'),
  releaseStatus: $('#release-status'),
  releases: $('#releases'),
  searchTools: $('#search-tools'),
  episodeView: $('#episode-view'),
  episodes: $('#episodes'),
  seasonTabs: $('#season-tabs'),
  episodeMeta: $('#episode-meta'),
  episodeStatus: $('#episode-status'),
  batchBlock: $('#batch-block'),
  batchList: $('#batch-list'),
  episodeDetail: $('#episode-detail'),
  episodeBar: $('#episode-bar'),
  episodeReleases: $('#episode-releases'),
  episodesBack: $('#episodes-back'),
  player: $('#player'),
  playerTitle: $('#player-title'),
  playerMeta: $('#player-meta'),
  playerStatus: $('#player-status'),
  video: $('#video'),
  buffer: $('#buffer'),
  bufferFill: $('#buffer-fill'),
  bufferLabel: $('#buffer-label'),
  files: $('#files'),
  closePlayer: $('#close-player'),
  subsBtn: $('#subs-btn'),
  subsMenu: $('#subs-menu'),
  searchForm: $('#search-form'),
  searchInput: $('#q'),
  logo: $('#logo'),
  homeBtn: $('#home-btn'),
  afBtn: $('#af-btn'),
  afView: $('#af-view'),
  afSearchBox: $('#af-search-box'),
  afForm: $('#af-form'),
  afQ: $('#af-q'),
  afStatus: $('#af-status'),
  afResults: $('#af-results'),
  afPager: $('#af-pager'),
  afAnime: $('#af-anime'),
  afBack: $('#af-back'),
  afTopBack: $('#af-top-back'),
  afHead: $('#af-head'),
  afSeasonTabs: $('#af-season-tabs'),
  afEpisodeMeta: $('#af-episode-meta'),
  afEpisodes: $('#af-episodes'),
};

const DIRECT = new Set(['mp4', 'm4v', 'webm', 'ogv']);
const VIDEO_EXT = new Set(['mp4', 'm4v', 'mkv', 'webm', 'avi', 'mov', 'ogv', 'ts']);
const HERO_INTERVAL = 9000;
const SUBS_PREF = 'anime-desk-subs-lang';

const state = {
  home: null,
  anime: null,
  releases: [],
  query: '',
  category: '1_2',
  filter: 'all',
  sort: 'episode',
  genre: null,
  heroIndex: 0,
  heroTimer: null,
  pollTimer: null,
  remuxTimer: null,
  progressTimer: null,
  subsTimer: null,
  subs: [],
  subsTrack: null,
  subsOpen: false,
  extraTitles: {},
  titlesAsked: new Set(),
  seasonTitles: {},
  seasonTitlesFor: null,
  episode: null,
  season: null,
  seasons: [],
  pages: 1,
  deepDone: null,
  currentPlay: null,
  canRemux: false,
  hls: null,
  af: {
    query: '',
    page: 1,
    pages: 0,
    results: [],
    anime: null,
    detail: null,
    season: null,
    episode: null,
  },
};

/* ---------- utilidades ---------- */

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[ch]));
}

function fmtBytes(n) {
  if (!n) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
  return `${(n / 1024 ** i).toFixed(i ? 1 : 0)} ${units[i]}`;
}

const SIZE_RE = /([\d.]+)\s*(B|KiB|MiB|GiB|TiB|KB|MB|GB|TB)/i;
const SIZE_MULT = {
  b: 1,
  kib: 1024,
  mib: 1024 ** 2,
  gib: 1024 ** 3,
  tib: 1024 ** 4,
  kb: 1000,
  mb: 1000 ** 2,
  gb: 1000 ** 3,
  tb: 1000 ** 4,
};

function sizeBytes(text) {
  const match = SIZE_RE.exec(String(text || ''));
  if (!match) return 0;
  return Number(match[1]) * (SIZE_MULT[match[2].toLowerCase()] || 1);
}

function shuffle(items) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function heroMeta(item) {
  const parts = [];
  if (item.score) parts.push(`${(item.score / 10).toFixed(1)} ★`);
  if (item.year) parts.push(item.year);
  if (item.episodes) parts.push(`${item.episodes} eps`);
  if (item.format && item.format !== 'TV') parts.push(item.format);
  return parts.join(' · ') || '—';
}

/* ---------- navegação ---------- */

function showView(name) {
  const isHome = name === 'home';
  els.homeView.classList.toggle('hidden', !isHome);
  els.browseView.classList.toggle('hidden', name !== 'browse');
  els.afView.classList.toggle('hidden', name !== 'af');
  if (isHome) startHeroTimer();
  else stopHeroTimer();
  window.scrollTo({ top: 0, behavior: 'auto' });
}

/* ---------- home ---------- */

async function loadHome() {
  showView('home');
  if (state.home) {
    renderHome();
    return;
  }

  els.homeStatus.textContent = 'Carregando catálogo…';
  try {
    const res = await fetch('/api/home');
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'falha ao carregar');
    state.home = data;
    state.heroIndex = 0;
    els.homeStatus.textContent = '';
    renderHome();
  } catch (err) {
    els.homeStatus.textContent = `Não foi possível carregar o catálogo: ${err.message}`;

    const retry = document.createElement('button');
    retry.type = 'button';
    retry.className = 'ghost';
    retry.textContent = 'Tentar novamente';
    retry.addEventListener('click', () => {
      state.home = null;
      loadHome();
    });
    els.homeStatus.append(' ', retry);
  }
}

function renderHome() {
  if (!state.home) return;
  renderGenreBar();
  renderHero();
  renderRows();
  startHeroTimer();
}

function renderHero() {
  const items = state.home?.hero || [];
  if (!items.length) return;

  state.heroIndex %= items.length;
  const item = items[state.heroIndex];

  els.hero.style.backgroundImage =
    `linear-gradient(90deg, rgba(8,10,16,.97) 0%, rgba(8,10,16,.78) 42%, rgba(8,10,16,.22) 100%), ` +
    `url("${item.banner}")`;

  const genres = item.genres.slice(0, 4)
    .map((genre) => `<span class="chip">${escapeHtml(genre)}</span>`)
    .join('');

  els.hero.innerHTML = `
    <div class="hero-content">
      <p class="kicker">Destaque</p>
      <h2>${escapeHtml(item.title)}</h2>
      <p class="hero-meta">${escapeHtml(heroMeta(item))}</p>
      <div class="chips">${genres}</div>
      <p class="hero-desc">${escapeHtml(item.description)}</p>
      <div class="hero-actions">
        <button class="primary" id="hero-play" type="button">Ver episódios</button>
      </div>
    </div>
    <div class="hero-dots">
      ${items.map((_, index) => `
        <button type="button" class="dot${index === state.heroIndex ? ' active' : ''}"
          data-dot="${index}" aria-label="Destaque ${index + 1}"></button>`).join('')}
    </div>`;

  $('#hero-play').addEventListener('click', () => openAnime(item));

  els.hero.querySelectorAll('[data-dot]').forEach((dot) => {
    dot.addEventListener('click', () => {
      state.heroIndex = Number(dot.dataset.dot);
      renderHero();
      startHeroTimer();
    });
  });
}

function startHeroTimer() {
  stopHeroTimer();
  if (!state.home?.hero?.length) return;
  if (els.homeView.classList.contains('hidden')) return;

  state.heroTimer = setInterval(() => {
    state.heroIndex = (state.heroIndex + 1) % state.home.hero.length;
    renderHero();
  }, HERO_INTERVAL);
}

function stopHeroTimer() {
  clearInterval(state.heroTimer);
  state.heroTimer = null;
}

function renderGenreBar() {
  const genres = state.home?.genres || [];
  els.genreBar.innerHTML = '';

  const makeChip = (label, active, onClick) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `genre-chip${active ? ' active' : ''}`;
    button.textContent = label;
    button.addEventListener('click', onClick);
    return button;
  };

  els.genreBar.appendChild(makeChip('Todos', !state.genre, () => {
    state.genre = null;
    renderGenreBar();
    renderRows();
  }));

  for (const genre of genres) {
    els.genreBar.appendChild(makeChip(genre, state.genre === genre, () => {
      state.genre = state.genre === genre ? null : genre;
      renderGenreBar();
      renderRows();
    }));
  }
}

function renderRows() {
  els.rows.innerHTML = '';

  for (const section of state.home?.sections || []) {
    let items = section.id === 'discover'
      ? shuffle(section.items).slice(0, 20)
      : section.items;

    if (state.genre) {
      items = items.filter((item) => item.genres.includes(state.genre));
    }
    if (!items.length) continue;

    const row = document.createElement('section');
    row.className = 'row';

    const head = document.createElement('div');
    head.className = 'row-head';
    head.innerHTML = `
      <h3>${escapeHtml(section.title)}</h3>
      <div class="row-nav">
        <button type="button" data-dir="-1" aria-label="Anterior">‹</button>
        <button type="button" data-dir="1" aria-label="Próximo">›</button>
      </div>`;

    const track = document.createElement('div');
    track.className = 'track';
    for (const item of items) track.appendChild(posterCard(item));

    head.querySelectorAll('[data-dir]').forEach((button) => {
      button.addEventListener('click', () => {
        track.scrollBy({ left: Number(button.dataset.dir) * track.clientWidth * 0.8, behavior: 'smooth' });
      });
    });

    row.appendChild(head);
    row.appendChild(track);
    els.rows.appendChild(row);
  }
}

function posterCard(item) {
  const card = document.createElement('button');
  card.type = 'button';
  card.className = 'poster';
  card.innerHTML = `
    <div class="poster-img" style="background-image:url('${item.cover}')">
      <span class="poster-score">${item.score ? (item.score / 10).toFixed(1) : '—'}</span>
    </div>
    <span class="poster-title">${escapeHtml(item.title)}</span>
    <span class="poster-sub">${escapeHtml([item.year, item.episodes ? `${item.episodes} eps` : ''].filter(Boolean).join(' · '))}</span>`;
  card.addEventListener('click', () => openAnime(item));
  return card;
}

/* ---------- browse / releases ---------- */

function openAnime(item) {
  state.anime = item;
  state.filter = 'all';
  state.sort = 'episode';
  state.extraTitles = {};
  state.titlesAsked = new Set();
  state.seasonTitles = {};
  state.seasonTitlesFor = null;
  state.episode = null;
  state.season = null;
  state.seasons = [];
  state.pages = 3;
  state.deepDone = null;
  showView('browse');
  renderBrowseMode();
  renderAnimeHead(item);
  updateToolbar();
  els.browseQ.value = item.titleRomaji || item.title;
  loadAnimeDetail(item);
  searchReleases(els.browseQ.value);
}

/** Modo anime mostra a grade de episódios; modo busca mostra a lista corrida. */
function renderBrowseMode() {
  const isAnime = Boolean(state.anime);
  els.searchTools.classList.toggle('hidden', isAnime);
  els.episodeView.classList.toggle('hidden', !isAnime);
  els.episodeDetail.classList.add('hidden');
  els.releaseStatus.textContent = '';
  els.releases.innerHTML = '';
}

/** Busca o detalhe no AniList: nomes de episódio, contagem e temporada. */
async function loadAnimeDetail(item) {
  if (item.episodeTitles) return;

  try {
    const res = await fetch(`/api/anime/${item.id}`);
    const data = await res.json();
    if (!res.ok) return;
    if (!state.anime || state.anime.id !== item.id) return;

    state.anime = { ...item, ...data };
    renderAnimeHead(state.anime);
    renderCurrentView();
    loadSeasonTitles(state.anime);
  } catch {
    /* sem detalhe: a lista fica com o nome do release */
  }
}

/** Nomes por temporada (TVmaze): uma consulta por série, cache no servidor. */
async function loadSeasonTitles(anime) {
  if (!anime?.id || state.seasonTitlesFor === anime.id) return;
  state.seasonTitlesFor = anime.id;

  try {
    const res = await fetch(`/api/episodes/${anime.id}/seasons`);
    const data = await res.json();
    if (!res.ok || !data.seasons) return;
    if (state.anime?.id !== anime.id) return;

    state.seasonTitles = data.seasons;
    renderCurrentView();
  } catch {
    /* segue com o que o AniList e o Kitsu deram */
  }
}

function renderAnimeHead(item) {
  if (!item) {
    els.animeHead.classList.add('hidden');
    els.animeHead.innerHTML = '';
    return;
  }

  els.animeHead.classList.remove('hidden');
  els.animeHead.innerHTML = `
    <div class="anime-cover" style="background-image:url('${item.cover}')"></div>
    <div class="anime-info">
      <h2>${escapeHtml(item.title)}</h2>
      <p class="muted">${escapeHtml(heroMeta(item))}</p>
      <div class="chips">
        ${item.genres.map((genre) => `<span class="chip">${escapeHtml(genre)}</span>`).join('')}
      </div>
      <p class="anime-desc">${escapeHtml(item.description)}</p>
      <div class="anime-actions">
        <button class="ghost" type="button" data-af>Abrir no AnimeFire →</button>
      </div>
    </div>`;

  els.animeHead.querySelector('[data-af]')?.addEventListener('click', () => {
    const title = item.titleRomaji || item.titleEnglish || item.title || '';
    els.afQ.value = title;
    openAf();
    afSearch(title, 1);
  });
}

function updateToolbar() {
  els.filters.querySelectorAll('[data-filter]').forEach((button) => {
    button.classList.toggle('active', button.dataset.filter === state.filter);
  });
  els.filters.querySelectorAll('[data-sort]').forEach((button) => {
    button.classList.toggle('active', button.dataset.sort === state.sort);
  });
}

async function searchReleases(query) {
  if (!query) return;

  state.query = query;
  els.releaseStatus.textContent = state.anime ? '' : 'Buscando releases…';
  els.episodeStatus.textContent = state.anime
    ? `Buscando releases em ${state.pages} página(s) por provedor…`
    : '';
  els.releases.innerHTML = '';

  try {
    const params = new URLSearchParams({
      q: query,
      c: state.category,
      pages: String(state.anime ? state.pages : 1),
    });
    const res = await fetch(`/api/search?${params}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'falha na busca');

    state.releases = data.results
      .map((release) => ({ ...release, meta: releaseMeta(release.title) }))
      // Só episódio isolado: pack, batch ou release com intervalo fica fora.
      .filter((release) => !release.meta.batch && !release.meta.range);

    if (state.anime) {
      if (!state.releases.length) {
        els.episodeStatus.textContent =
          'Nenhum release encontrado. Tente outro título ou outra categoria no campo acima.';
      }
      renderCurrentView();
      deepSearch(query);
      return;
    }

    els.releaseStatus.textContent = state.releases.length
      ? `${state.releases.length} releases encontrados para "${query}"`
      : 'Nenhum release encontrado. Tente outro título ou outra categoria.';
    renderReleases();
  } catch (err) {
    state.releases = [];
    if (state.anime) els.episodeStatus.textContent = `Erro: ${err.message}`;
    else els.releaseStatus.textContent = `Erro: ${err.message}`;
  }
}

/* O título do nyaa segue padrões como:
   [Fansub] Nome do anime S2 - 12v2 [1080p][HEVC].mkv
   [Fansub] Nome do anime (01-12) [1080p].mkv
   A partir dele extraímos temporada, episódio e intervalo. */

function cleanReleaseTitle(title) {
  return String(title)
    .replace(/^\s*\[[^\]]{1,48}\]\s*/, '')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\((?:[^)]*?(?:2160p|1080p|720p|480p|hevc|av1|x26[45]|aac|flac|multi|dual)[^)]*?)\)/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseSeason(text) {
  const patterns = [
    /\bS(\d{1,2})(?!\d)/,
    /\bSeason\s*(\d{1,2})\b/i,
    /\b(\d{1,2})(?:st|nd|rd|th)\s+Season\b/i,
    /\bTemporada\s*(\d{1,2})\b/i,
    /\b(\d{1,2})\s*ª\s*Temporada\b/i,
  ];

  for (const pattern of patterns) {
    const match = pattern.exec(text);
    if (!match) continue;
    const value = Number(match[1]);
    if (value > 0 && value < 100) return value;
  }

  return null;
}

function parseEpisode(text) {
  let match = /\bS\d{1,2}E(\d{1,4}(?:\.\d+)?)\b/i.exec(text);
  if (match) return Number(match[1]);

  match = /\s-\s*(\d{1,4}(?:\.\d+)?)\s*(?:v\d+)?(?:\b|$)/i.exec(text);
  if (match) return Number(match[1]);

  match = /(?:^|[^A-Za-z])E(\d{1,4}(?:\.\d+)?)\b/.exec(text);
  if (match) return Number(match[1]);

  match = /\b(?:ep|episode|epis[oó]dio)\s*\.?\s*(\d{1,4}(?:\.\d+)?)\b/i.exec(text);
  if (match) return Number(match[1]);

  // Alguns grupos omitem o hífen: "Nome do anime 12 [1080p]".
  match = /\b(\d{1,4}(?:\.\d+)?)\s*(?:v\d+)?\s*$/.exec(text);
  if (match) {
    const value = Number(match[1]);
    const before = text.slice(0, match.index);
    const isYear = value >= 1900 && value <= 2100;
    const isPart = /\b(?:season|s|part|temporada|vol(?:ume)?)\s*$/i.test(before);
    if (value >= 1 && !isYear && !isPart) return value;
  }

  return null;
}

function parseRange(text) {
  const match = /\b(\d{1,4})\s*[-~–]\s*(\d{1,4})\b/.exec(text);
  if (!match) return null;

  const start = Number(match[1]);
  const end = Number(match[2]);
  if (start < 1 || end <= start || end > 1900) return null;

  // "Part 2 - 07" é episódio 7 da parte 2, não o intervalo 2–7.
  const before = text.slice(0, match.index);
  if (/\b(?:part|season|s|vol(?:ume)?|temporada)\s*$/i.test(before)) return null;

  return [start, end];
}

function releaseMeta(title) {
  const group = /^\s*\[([^\]]{1,48})\]/.exec(title);
  const resolution = /\b(2160p|1080p|720p|480p)\b/i.exec(title);
  const clean = cleanReleaseTitle(title);

  const season = parseSeason(clean);
  const range = parseRange(clean);
  const episode = range ? null : parseEpisode(clean);
  const batchWord = /\b(batch|complete|completo|completa|cole[cç][aã]o|collection)\b/i.test(clean);
  const batch = Boolean(range || batchWord || (episode === null && season !== null));

  return {
    group: group ? group[1] : '',
    resolution: resolution ? resolution[1].toLowerCase() : '',
    season,
    episode,
    range,
    batch,
  };
}

function formatEpisode(meta) {
  if (meta.range) {
    const pad = (value) => String(value).padStart(2, '0');
    return `${pad(meta.range[0])}–${pad(meta.range[1])}`;
  }
  return meta.episode === null ? '' : `EP ${meta.episode}`;
}

function groupReleases(items) {
  const groups = new Map();

  for (const item of items) {
    const { season, episode, batch } = item.meta;
    let key;
    let label;

    if (season !== null) {
      key = `season:${season}`;
      label = `Temporada ${season}`;
    } else if (!batch && episode !== null) {
      key = 'episodes';
      label = 'Episódios';
    } else if (batch) {
      key = 'batch';
      label = 'Batches e temporadas';
    } else {
      key = 'other';
      label = 'Filmes e especiais';
    }

    const group = groups.get(key) || { key, label, season, items: [] };
    group.items.push(item);
    groups.set(key, group);
  }

  const rank = (group) => {
    if (group.key.startsWith('season:')) return 0;
    if (group.key === 'episodes') return 1;
    if (group.key === 'batch') return 2;
    return 3;
  };

  return [...groups.values()].sort((a, b) => {
    if (rank(a) !== rank(b)) return rank(a) - rank(b);
    return (a.season ?? 0) - (b.season ?? 0);
  });
}

function renderReleases() {
  els.releases.innerHTML = '';
  if (!state.releases.length) return;

  const filtered = state.releases.filter((release) => {
    if (state.filter === 'batch') return release.meta.batch;
    if (state.filter === 'ep') return !release.meta.batch;
    return true;
  });

  if (!filtered.length) {
    els.releases.innerHTML = '<p class="status">Nada nesse filtro. Troque para "Todos".</p>';
    return;
  }

  for (const group of groupReleases(filtered)) {
    group.items.sort(sorter(state.sort));
    els.releases.appendChild(releaseSection(`${group.label} (${group.items.length})`, group.items));
  }
}

/* ---------- episódios ---------- */

function renderCurrentView() {
  if (state.anime) {
    if (state.episode) renderEpisodeDetail();
    else renderEpisodeView();
    fetchMissingTitles();
    return;
  }
  renderReleases();
}

/**
 * Temporada de um release. Quando o título não traz `S2`/`2nd Season`, o número
 * é absoluto e o `season-offsets.json` diz em que temporada ele cai.
 */
function seasonOf(meta) {
  if (meta.season) return meta.season;
  if (meta.episode === null || meta.episode === undefined) return null;

  const offsets = state.anime?.seasonOffsets || {};
  const entries = Object.entries(offsets)
    .map(([key, start]) => ({ season: Number(key), start: Number(start) }))
    .sort((a, b) => a.start - b.start);

  let hit = null;
  for (const entry of entries) {
    if (meta.episode >= entry.start) hit = entry;
  }

  if (hit) return hit.season;

  // Abaixo do primeiro mapa conhecido: se o mapa começa na temporada 2, é a 1.
  const second = entries.find((entry) => entry.season === 2);
  return second ? 1 : null;
}

/** Número do episódio dentro da temporada. */
function localNumberOf(meta) {
  if (meta.season) return meta.episode;
  const season = seasonOf(meta);
  if (season === null || season === undefined) return meta.episode;
  const start = state.anime?.seasonOffsets?.[season];
  if (!start) return meta.episode;
  return meta.episode - start + 1;
}

function buildEpisodeIndex() {
  const seasons = new Map();

  for (const release of state.releases) {
    const meta = release.meta;
    const season = seasonOf(meta);
    const key = season ?? 0;

    let bucket = seasons.get(key);
    if (!bucket) {
      bucket = { season, episodes: new Map(), extras: [] };
      seasons.set(key, bucket);
    }

    if (meta.batch || meta.range || meta.episode === null) {
      bucket.extras.push(release);
      continue;
    }

    const number = localNumberOf(meta);
    let entry = bucket.episodes.get(number);
    if (!entry) {
      entry = { number, releases: [] };
      bucket.episodes.set(number, entry);
    }
    entry.releases.push(release);
  }

  return seasons;
}

function episodeThumb(season, number) {
  const absolute = season === null || season === undefined
    ? number
    : absoluteEpisode({ season, episode: number, range: null });
  const list = state.anime?.episodeTitles || [];
  const hit = list.find((ep) => ep.number === absolute && ep.thumbnail);
  return hit?.thumbnail || state.anime?.cover || '';
}

/** Índices de release por (temporada:episódio) e por número absoluto. */
function buildReleaseMaps() {
  const composite = new Map();
  const absolute = new Map();

  for (const release of state.releases) {
    const meta = release.meta;
    if (meta.range || meta.episode === null) continue;

    const key = `${seasonOf(meta) ?? 0}:${localNumberOf(meta)}`;
    if (!composite.has(key)) composite.set(key, []);
    composite.get(key).push(release);

    const abs = absoluteEpisode(meta);
    if (abs === null) continue;
    if (!absolute.has(abs)) absolute.set(abs, []);
    absolute.get(abs).push(release);
  }

  return { composite, absolute };
}

/** Lista do TVmaze: temporada + episódio, a ordem da ficha da série. */
function referenceFromTvmaze(maps) {
  const seasons = state.seasonTitles || {};
  const entries = [];

  for (const [seasonKey, map] of Object.entries(seasons)) {
    const season = Number(seasonKey);
    if (!Number.isInteger(season) || season < 1) continue;

    for (const [numberKey, title] of Object.entries(map)) {
      const number = Number(numberKey);
      if (!Number.isInteger(number) || number < 1) continue;
      entries.push({
        season,
        number,
        title,
        releases: maps.composite.get(`${season}:${number}`) || [],
      });
    }
  }

  entries.sort((a, b) => a.season - b.season || a.number - b.number);
  return entries;
}

/** Lista do AniList: numeração absoluta da série. */
function referenceFromAnilist(maps) {
  const list = state.anime?.episodeTitles || [];

  return list
    .map((ep) => ({
      season: null,
      number: ep.number,
      title: ep.title,
      releases: maps.absolute.get(ep.number) || [],
    }))
    .sort((a, b) => a.number - b.number);
}

/** Fração dos releases que cai dentro da lista de referência. */
function referenceCoverage(entries, mode) {
  const keys = new Set(entries.map((entry) => (
    mode === 'season' ? `${entry.season}:${entry.number}` : entry.number
  )));

  let matched = 0;
  let total = 0;

  for (const release of state.releases) {
    const meta = release.meta;
    if (meta.range || meta.episode === null) continue;
    total += 1;

    const key = mode === 'season'
      ? `${seasonOf(meta) ?? 0}:${localNumberOf(meta)}`
      : absoluteEpisode(meta);
    if (keys.has(key)) matched += 1;
  }

  return total ? matched / total : 0;
}

function trackerSeasons() {
  const seasons = new Set();
  for (const release of state.releases) {
    const season = seasonOf(release.meta);
    if (season) seasons.add(season);
  }
  return seasons;
}

function chooseReference(maps) {
  const tvmaze = referenceFromTvmaze(maps);
  const seasons = trackerSeasons();

  if (tvmaze.length) {
    const tvmazeSeasons = new Set(tvmaze.map((entry) => entry.season));
    // Só usa o TVmaze se ele cobre *todas* as temporadas vistas nos releases;
    // senão episódio de temporada não catalogada some da grade.
    const covered = [...seasons].every((season) => tvmazeSeasons.has(season));
    if (covered) return { entries: tvmaze, mode: 'season', source: 'tvmaze' };
  }

  // Release com temporada explícita: a grade é por temporada, uma aba para cada.
  if (seasons.size) return null;

  const anilist = referenceFromAnilist(maps);
  if (anilist.length && referenceCoverage(anilist, 'number') >= 0.5) {
    return { entries: anilist, mode: 'number', source: 'anilist' };
  }

  return null;
}

function groupReference(entries) {
  const groups = new Map();

  for (const entry of entries) {
    const key = entry.season ?? 'none';
    if (!groups.has(key)) groups.set(key, { season: entry.season ?? null, entries: [] });
    groups.get(key).entries.push(entry);
  }

  return [...groups.values()].sort((a, b) => (a.season ?? Infinity) - (b.season ?? Infinity));
}

function pickBestRelease(releases) {
  if (!Array.isArray(releases) || !releases.length) return null;

  return releases
    .slice()
    .sort((a, b) => (b.seeders - a.seeders) || (sizeBytes(a.size) - sizeBytes(b.size)))[0];
}

/** Clique no episódio: abre o player no melhor release e deixa a lista atrás. */
function playEpisode(season, number, title, releases) {
  state.episode = { season, number, title, releases };
  renderEpisodeDetail();

  const best = pickBestRelease(releases);
  if (!best) {
    els.episodeStatus.textContent = 'Nenhum release deste episódio ainda.';
    return;
  }

  startPlay(best);
}

function renderReferenceCards(group, mode) {
  els.episodes.innerHTML = '';

  for (const entry of group.entries) {
    const season = mode === 'season' ? entry.season : null;
    const title = entry.title || episodeTitleFor({ season, episode: entry.number, range: null });
    const thumb = episodeThumb(season, entry.number);
    const available = entry.releases.length > 0;

    const card = document.createElement('button');
    card.type = 'button';
    card.className = `ep-card${available ? '' : ' empty'}`;
    card.disabled = !available;
    card.innerHTML = `
      <span class="ep-thumb" style="background-image:url('${thumb}')">
        <span class="ep-play">▶</span>
        ${entry.releases.length > 1 ? `<span class="ep-count">${entry.releases.length}</span>` : ''}
      </span>
      <span class="ep-label">Ep. ${entry.number}</span>
      ${title ? `<span class="ep-title">${escapeHtml(title)}</span>` : ''}`;

    card.addEventListener('click', () => {
      playEpisode(season, entry.number, title, entry.releases);
    });

    els.episodes.appendChild(card);
  }
}

function renderSeasonTabs(groups) {
  els.seasonTabs.innerHTML = '';
  if (groups.length < 2) return;

  for (const group of groups) {
    const key = group.season ?? 0;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `season-tab${key === state.season ? ' active' : ''}`;
    button.textContent = group.season === null ? 'Sem temporada' : `T${group.season}`;
    button.addEventListener('click', () => {
      state.season = key;
      state.episode = null;
      renderEpisodeView();
    });
    els.seasonTabs.appendChild(button);
  }
}

function renderEpisodeCards(bucket) {
  els.episodes.innerHTML = '';
  const numbers = [...bucket.episodes.keys()].sort((a, b) => a - b);

  for (const number of numbers) {
    const entry = bucket.episodes.get(number);
    const title = episodeTitleFor({ season: bucket.season, episode: number, range: null });
    const thumb = episodeThumb(bucket.season, number);

    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'ep-card';
    card.innerHTML = `
      <span class="ep-thumb" style="background-image:url('${thumb}')">
        <span class="ep-play">▶</span>
        ${entry.releases.length > 1 ? `<span class="ep-count">${entry.releases.length}</span>` : ''}
      </span>
      <span class="ep-label">Ep. ${number}</span>
      ${title ? `<span class="ep-title">${escapeHtml(title)}</span>` : ''}`;
    card.addEventListener('click', () => {
      playEpisode(bucket.season, number, title, entry.releases);
    });
    els.episodes.appendChild(card);
  }
}

function renderExtras(releases) {
  els.batchList.innerHTML = '';
  if (!releases.length) {
    els.batchBlock.classList.add('hidden');
    return;
  }

  for (const item of releases.slice().sort(sorter('date'))) {
    els.batchList.appendChild(releaseRow(item));
  }
  els.batchBlock.classList.remove('hidden');
}

function renderEpisodeView() {
  if (!state.anime) return;

  els.episodeDetail.classList.add('hidden');
  els.episodeView.classList.remove('hidden');
  els.episodeStatus.textContent = state.releases.length ? '' : 'Buscando releases no nyaa…';

  const index = buildEpisodeIndex();
  const extras = [...index.values()].flatMap((bucket) => bucket.extras);
  const maps = buildReleaseMaps();
  const reference = chooseReference(maps);

  if (reference) {
    renderReferenceView(reference, extras);
    return;
  }

  renderTrackedView(index, extras);
}

function renderReferenceView(reference, extras) {
  const groups = groupReference(reference.entries);
  const withReleases = groups.filter((group) => group.entries.some((entry) => entry.releases.length));
  const fallback = withReleases.length ? withReleases[withReleases.length - 1] : groups[groups.length - 1];
  const keys = groups.map((group) => group.season ?? 0);

  if (state.season === null || !keys.includes(state.season)) {
    state.season = fallback.season ?? 0;
  }

  const group = groups.find((item) => (item.season ?? 0) === state.season) || fallback;
  const ready = reference.entries.filter((entry) => entry.releases.length).length;

  els.episodeMeta.textContent = [
    group.season !== null ? `Temporada ${group.season}` : '',
    state.anime.episodes ? `${state.anime.episodes} episódios` : '',
    `${ready} com release`,
    reference.source === 'tvmaze' ? 'ordem do TVmaze' : 'ordem do AniList',
  ].filter(Boolean).join(' · ');

  renderSeasonTabs(groups);
  renderReferenceCards(group, reference.mode);
  renderExtras(extras);
  renderGapButton(reference);
}

/** Episódio sem release na busca: oferece varrer mais páginas dos provedores. */
/**
 * Série com várias temporadas: uma busca por título devolve o que o tracker
 * ordenou por seeds, então temporadas antigas ficam de fora. Aqui é feita uma
 * busca por `Título S2`, `S3`…, juntando o que faltar.
 */
async function deepSearch(query) {
  if (!state.anime || !query) return;
  if (state.deepDone === state.anime.id) return;
  state.deepDone = state.anime.id;

  const seasons = new Set();
  for (const release of state.releases) {
    if (release.meta.season) seasons.add(release.meta.season);
  }

  const targets = [...seasons].sort((a, b) => a - b).filter((season) => season > 1).slice(0, 4);
  if (!targets.length) return;

  const seen = new Set(state.releases.map((release) => (
    release.infoHash || `${release.id}:${release.title}`
  )));

  for (const season of targets) {
    try {
      const params = new URLSearchParams({
        q: `${query} S${season}`,
        c: state.category,
        pages: '2',
      });
      const res = await fetch(`/api/search?${params}`);
      const data = await res.json();
      if (!res.ok || !Array.isArray(data.results)) continue;

      let added = 0;
      for (const release of data.results) {
        const key = release.infoHash || `${release.id}:${release.title}`;
        if (seen.has(key)) continue;
        seen.add(key);

        const meta = releaseMeta(release.title);
        if (meta.batch || meta.range) continue;

        state.releases.push({ ...release, meta });
        added += 1;
      }

      if (added && state.anime) renderCurrentView();
    } catch {
      /* temporada sem resultado ou provedor fora */
    }
  }
}

function renderGapButton(reference) {
  if (!els.episodeStatus) return;

  const missing = reference.entries.filter((entry) => !entry.releases.length).length;
  els.episodeStatus.textContent = missing
    ? `${missing} episódio(s) da lista oficial sem release na busca. `
    : '';

  if (!missing) return;

  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'ghost';
  const max = 6;
  button.textContent = state.pages >= max
    ? `Limite de ${max} páginas`
    : `Buscar mais (${state.pages} páginas usadas)`;
  button.disabled = state.pages >= max;
  button.addEventListener('click', () => {
    state.pages = Math.min(max, state.pages + 2);
    searchReleases(state.query);
  });
  els.episodeStatus.appendChild(button);
}

/** Sem referência: a grade nasce dos próprios releases. */
function renderTrackedView(index, extras) {
  const seasons = [...index.values()]
    .filter((bucket) => bucket.episodes.size)
    .sort((a, b) => (a.season ?? Infinity) - (b.season ?? Infinity));

  state.seasons = seasons;

  if (!seasons.length) {
    els.seasonTabs.innerHTML = '';
    els.episodes.innerHTML = '';
    els.episodeMeta.textContent = '';
    if (state.releases.length) {
      els.episodeStatus.textContent =
        'Nenhum episódio listado nos releases. Os pacotes estão abaixo.';
    }
    renderExtras(extras);
    return;
  }

  const keys = seasons.map((bucket) => bucket.season ?? 0);
  if (state.season === null || !keys.includes(state.season)) {
    const numbered = seasons.filter((bucket) => bucket.season !== null);
    state.season = numbered.length ? numbered[numbered.length - 1].season : keys[0];
  }

  const bucket = seasons.find((item) => (item.season ?? 0) === state.season) || seasons[0];

  els.episodeMeta.textContent = [
    seasons.length > 1 && bucket.season !== null ? `Temporada ${bucket.season}` : '',
    state.anime.episodes ? `${state.anime.episodes} episódios` : '',
    `${bucket.episodes.size} disponíveis`,
  ].filter(Boolean).join(' · ');

  renderSeasonTabs(seasons);
  renderEpisodeCards(bucket);
  renderExtras(extras);
}

/** Número absoluto -> temporada/episódio do tracker, quando o mapa existe. */
function localizeEpisode(number, season) {
  if (season !== null && season !== undefined) return { season, number };

  const offsets = state.anime?.seasonOffsets || {};
  const entries = Object.entries(offsets)
    .map(([key, start]) => ({ season: Number(key), start: Number(start) }))
    .sort((a, b) => a.start - b.start);

  let hit = null;
  for (const entry of entries) {
    if (number >= entry.start) hit = entry;
  }

  if (!hit) return { season: null, number };
  return { season: hit.season, number: number - hit.start + 1 };
}

function renderEpisodeDetail() {
  if (!state.anime || !state.episode) return;

  const { number, season } = state.episode;
  let title = state.episode.title || '';
  let list = state.episode.releases;

  if (!Array.isArray(list)) {
    const index = buildEpisodeIndex();
    const bucket = [...index.values()].find((item) => (item.season ?? 0) === (season ?? 0));
    const entry = bucket?.episodes.get(number);
    list = entry ? entry.releases : [];
    title = episodeTitleFor({ season, episode: number, range: null });
  }

  const releases = list.slice().sort(sorter('seeders'));
  const local = localizeEpisode(number, season ?? null);

  els.episodeView.classList.add('hidden');
  els.episodeDetail.classList.remove('hidden');
  els.episodeReleases.innerHTML = '';

  const localText = local.season
    ? `Temporada ${local.season} · ep. ${local.number} no tracker`
    : '';

  els.episodeBar.innerHTML = `
    <div class="episode-bar-text">
      <h3>EP ${number}${title ? ` · ${escapeHtml(title)}` : ''}</h3>
      <p class="muted">${[localText, `${releases.length} release(s)`].filter(Boolean).join(' · ')}</p>
    </div>`;

  if (!releases.length) {
    els.episodeReleases.innerHTML = '<p class="status">Nenhum release deste episódio.</p>';
    return;
  }

  for (const item of releases) els.episodeReleases.appendChild(releaseRow(item));
}

function sorter(kind) {
  if (kind === 'episode') {
    return (a, b) => {
      const aEp = a.meta.episode !== null && !a.meta.range;
      const bEp = b.meta.episode !== null && !b.meta.range;
      if (aEp !== bEp) return aEp ? -1 : 1;

      if (aEp) return a.meta.episode - b.meta.episode || b.seeders - a.seeders;

      const aStart = a.meta.range ? a.meta.range[0] : Number.POSITIVE_INFINITY;
      const bStart = b.meta.range ? b.meta.range[0] : Number.POSITIVE_INFINITY;
      return aStart - bStart || b.seeders - a.seeders;
    };
  }

  if (kind === 'size') return (a, b) => sizeBytes(b.size) - sizeBytes(a.size);
  if (kind === 'date') return (a, b) => String(b.date).localeCompare(String(a.date));
  return (a, b) => b.seeders - a.seeders;
}

function releaseSection(title, items) {
  const section = document.createElement('section');
  section.className = 'release-section';

  const heading = document.createElement('h3');
  heading.textContent = title;
  section.appendChild(heading);

  for (const item of items) section.appendChild(releaseRow(item));
  return section;
}

function hasOffset(meta) {
  const offsets = state.anime?.seasonOffsets || {};
  return Boolean(meta.season && offsets[meta.season]);
}

/**
 * Temporada > 1 num anime de série longa (entrada única no AniList, tipo One
 * Piece/Black Clover): o número do release não é o número do episódio. Sem mapa
 * em `season-offsets.json`, não dá para casar nome — melhor mostrar o release.
 */
function seasonMappingKnown(meta) {
  const anime = state.anime;
  if (!anime) return false;
  if (hasOffset(meta)) return true;
  if (!meta.season || meta.season <= 1) return true;

  const total = anime.episodes;
  return Boolean(total && total <= 40);
}

/** Número absoluto do episódio na série: temporada + offset quando existe. */
function absoluteEpisode(meta) {
  if (meta.range || meta.episode === null) return null;
  const offsets = state.anime?.seasonOffsets || {};
  if (meta.season && offsets[meta.season]) return offsets[meta.season] + meta.episode - 1;
  return meta.episode;
}

function titleForAbsolute(number) {
  const list = state.anime?.episodeTitles;
  if (Array.isArray(list)) {
    const hit = list.find((ep) => ep.number === number);
    if (hit?.title) return hit.title;
  }
  return state.extraTitles?.[number] || '';
}

function seasonTitleFor(meta) {
  const season = meta.season ?? 0;
  const map = state.seasonTitles?.[String(season)];
  return map?.[String(meta.episode)] || '';
}

function episodeTitleFor(meta) {
  const anime = state.anime;
  if (!anime || meta.range || meta.episode === null) return '';

  // TVmaze numera como o tracker (temporada + episódio): é o nome oficial.
  const official = seasonTitleFor(meta);
  if (official) return official;

  if (!seasonMappingKnown(meta)) return '';

  const absolute = absoluteEpisode(meta);
  if (absolute === null) return '';
  if (anime.episodes && absolute > anime.episodes && !hasOffset(meta)) return '';

  const direct = titleForAbsolute(absolute);
  if (direct) return direct;

  // Sequência listada em numeração absoluta ("Episódio 13" numa temporada de 12):
  // o AniList numera pelo site de streaming, o torrent numera pela temporada.
  const list = anime.episodeTitles || [];
  const base = list.length ? list[0].number : 0;
  if (!hasOffset(meta) && base > 1 && anime.episodes && base > anime.episodes) {
    const shifted = titleForAbsolute(meta.episode + base - 1);
    if (shifted) return shifted;
  }

  return '';
}

async function fetchMissingTitles() {
  const anime = state.anime;
  if (!anime?.id || !state.releases.length) return;
  // Sem o detalhe não há offsets nem contagem: a busca por número seria chute.
  if (!Array.isArray(anime.episodeTitles)) return;

  const wanted = [];
  for (const release of state.releases) {
    if (seasonTitleFor(release.meta)) continue;
    if (!seasonMappingKnown(release.meta)) continue;
    const absolute = absoluteEpisode(release.meta);
    if (!absolute || titleForAbsolute(absolute)) continue;
    if (state.titlesAsked.has(absolute)) continue;
    if (anime.episodes && absolute > anime.episodes && !hasOffset(release.meta)) continue;
    wanted.push(absolute);
  }

  const numbers = [...new Set(wanted)].sort((a, b) => a - b).slice(0, 40);
  if (!numbers.length) return;

  for (const number of numbers) state.titlesAsked.add(number);

  try {
    const res = await fetch(`/api/episodes/${anime.id}?numbers=${numbers.join(',')}`);
    const data = await res.json();
    if (!res.ok || !data.titles) return;
    if (state.anime?.id !== anime.id) return;

    Object.assign(state.extraTitles, data.titles);
    renderCurrentView();
  } catch {
    /* sem nomes: a linha segue com o título do release */
  }
}

function releaseHeading(item) {
  const name = episodeTitleFor(item.meta);
  if (!name) return { heading: item.title, sub: '' };

  return {
    heading: `EP ${item.meta.episode} · ${name}`,
    sub: item.title,
  };
}

function releaseRow(item) {
  const chips = [];
  if (item.source && item.source !== 'nyaa') chips.push(`<span class="chip src">${escapeHtml(item.source)}</span>`);
  if (item.meta.group) chips.push(`<span class="chip">${escapeHtml(item.meta.group)}</span>`);
  if (item.meta.resolution) chips.push(`<span class="chip res">${item.meta.resolution}</span>`);
  const episode = formatEpisode(item.meta);
  if (episode) chips.push(`<span class="chip ep">${escapeHtml(episode)}</span>`);
  if (item.meta.batch) chips.push('<span class="chip batch">batch</span>');
  chips.push(`<span class="chip dim">${escapeHtml(item.size)}</span>`);
  chips.push(`<span class="chip dim">${escapeHtml(item.date)}</span>`);

  const { heading, sub } = releaseHeading(item);

  const row = document.createElement('article');
  row.className = 'release';
  row.innerHTML = `
    <div class="release-main">
      <h4>${escapeHtml(heading)}</h4>
      ${sub ? `<p class="release-sub">${escapeHtml(sub)}</p>` : ''}
      <div class="chips">${chips.join('')}</div>
    </div>
    <div class="release-side">
      <span class="seed">▲ ${item.seeders}</span>
      <span class="leech">▼ ${item.leechers}</span>
      <button class="primary play" type="button">Assistir</button>
      <a href="${escapeHtml(item.url)}" target="_blank" rel="noreferrer noopener">nyaa</a>
    </div>`;

  row.querySelector('.play').addEventListener('click', () => startPlay(item));
  return row;
}

/* ---------- player ---------- */

async function startPlay(item) {
  stopPolling();
  stopRemuxPoll();
  stopProgressPoll();
  hideBuffer();
  destroyHls();
  state.currentPlay = null;

  els.player.classList.remove('hidden');
  document.body.classList.add('locked');
  els.playerTitle.textContent = item.title;
  els.playerMeta.textContent = `${item.size} · ${item.seeders} seeds`;
  els.playerStatus.textContent = 'Conectando ao torrent…';
  els.files.innerHTML = '';
  resetSubs();
  els.video.removeAttribute('src');
  els.video.load();

  try {
    const res = await fetch('/api/open', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ magnet: item.magnet }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'falha ao abrir o torrent');
    pollStatus(data.infoHash);
  } catch (err) {
    els.playerStatus.textContent = err.message;
  }
}

function pollStatus(hash) {
  const tick = async () => {
    try {
      const res = await fetch(`/api/status/${hash}`);
      const status = await res.json();

      if (status.state === 'loading') {
        els.playerStatus.textContent =
          `Buscando peers… ${Math.round((status.progress || 0) * 100)}% · ${status.peers || 0} peers`;
        return;
      }
      if (status.state === 'error') {
        stopPolling();
        els.playerStatus.textContent = `Erro: ${status.error}`;
        return;
      }
      if (status.state === 'ready') {
        stopPolling();
        els.playerStatus.textContent = `${status.peers} peers conectados`;
        showFiles(hash, status.files);
        return;
      }
      els.playerStatus.textContent = 'Aguardando metadados…';
    } catch (err) {
      els.playerStatus.textContent = err.message;
    }
  };

  tick();
  state.pollTimer = setInterval(tick, 1500);
}

function stopPolling() {
  clearInterval(state.pollTimer);
  state.pollTimer = null;
}

function showFiles(hash, files) {
  const videos = files.filter((file) => VIDEO_EXT.has(file.ext));
  els.files.innerHTML = '';

  if (!videos.length) {
    els.playerStatus.textContent = 'Nenhum arquivo de vídeo neste torrent.';
    return;
  }

  const list = document.createElement('div');
  list.className = 'file-list';

  for (const file of videos) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.idx = String(file.idx);
    button.textContent = `${file.name} · ${fmtBytes(file.length)}`;
    button.addEventListener('click', () => play(hash, file, button));
    list.appendChild(button);
  }
  els.files.appendChild(list);

  const best = videos.slice().sort((a, b) => b.length - a.length)[0];
  const bestButton = [...list.querySelectorAll('button')]
    .find((button) => button.dataset.idx === String(best.idx));
  play(hash, best, bestButton);
}

function play(hash, file, button) {
  for (const btn of els.files.querySelectorAll('button')) btn.classList.remove('active');
  button?.classList.add('active');

  stopRemuxPoll();
  stopProgressPoll();
  hideBuffer();
  destroyHls();
  els.video.removeAttribute('src');
  els.video.load();
  state.currentPlay = { hash, file };

  loadSubs(hash, file);

  const direct = DIRECT.has(file.ext);
  const fallback = !direct && !state.canRemux;

  if (!direct && !fallback) {
    prepareRemux(hash, file);
    return;
  }

  els.video.src = `/api/stream/${hash}/${file.idx}`;
  els.playerMeta.textContent =
    `${file.name} · ${fmtBytes(file.length)}` +
    (direct ? '' : ' · direto (sem ffmpeg)');

  if (fallback) {
    els.playerStatus.textContent =
      'ffmpeg ausente: mkv só toca se o navegador suportar. winget install Gyan.FFmpeg';
  }

  setBuffer(0, 'Conectando aos peers…');
  watchProgress(hash, file);
  els.video.play().catch(() => {});
}

/* ---------- preparo e buffer ---------- */

function setBuffer(percent, label) {
  els.buffer.classList.remove('hidden');
  els.bufferFill.style.width = `${Math.max(0, Math.min(100, percent))}%`;
  els.bufferLabel.textContent = label;
}

function hideBuffer() {
  els.buffer.classList.add('hidden');
  els.bufferFill.style.width = '0%';
}

function fmtEta(seconds) {
  const total = Math.max(1, Math.round(seconds));
  if (total < 60) return `${total}s`;
  const minutes = Math.floor(total / 60);
  return `${minutes}min ${total % 60}s`;
}

async function prepareRemux(hash, file) {
  els.playerMeta.textContent = `${file.name} · ${fmtBytes(file.length)} · preparando mp4`;
  setBuffer(0, 'Preparando o vídeo (só na primeira vez)…');

  try {
    const res = await fetch(`/api/remux/${hash}/${file.idx}/prepare`, { method: 'POST' });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'falha ao preparar o vídeo');

    if (data.state === 'done') {
      playCached(hash, file);
      return;
    }
    pollRemux(hash, file);
  } catch (err) {
    stopRemuxPoll();
    setBuffer(0, `Não foi possível preparar: ${err.message}`);
  }
}

function pollRemux(hash, file) {
  stopRemuxPoll();

  const tick = async () => {
    if (!state.currentPlay || state.currentPlay.file.idx !== file.idx) return;

    try {
      const res = await fetch(`/api/remux-status/${hash}/${file.idx}`);
      const data = await res.json();

      if (data.state === 'done') {
        stopRemuxPoll();
        playCached(hash, file);
        return;
      }
      if (data.state === 'error') {
        stopRemuxPoll();
        setBuffer(0, `Erro ao converter: ${data.error}`);
        return;
      }
      if (data.state === 'queued') {
        setBuffer(0, 'Na fila para converter…');
        return;
      }

      const percent = data.percent || 0;
      const eta = data.etaSeconds ? ` · ~${fmtEta(data.etaSeconds)}` : '';
      setBuffer(percent, `Convertendo para mp4… ${Math.round(percent)}%${eta}`);
    } catch (err) {
      stopRemuxPoll();
      setBuffer(0, `Erro ao consultar o preparo: ${err.message}`);
    }
  };

  tick();
  state.remuxTimer = setInterval(tick, 1200);
}

function stopRemuxPoll() {
  clearInterval(state.remuxTimer);
  state.remuxTimer = null;
}

function playCached(hash, file) {
  els.video.src = `/api/remux/${hash}/${file.idx}`;
  els.playerMeta.textContent = `${file.name} · ${fmtBytes(file.length)} · mp4 em cache`;
  setBuffer(0, 'Abrindo vídeo…');
  els.video.play().catch(() => {});
}

function watchProgress(hash, file) {
  stopProgressPoll();

  const tick = async () => {
    if (!state.currentPlay || state.currentPlay.file.idx !== file.idx) return;

    try {
      const res = await fetch(`/api/status/${hash}`);
      const data = await res.json();
      const current = data.files?.find((entry) => entry.idx === file.idx);
      if (!current) return;

      const percent = Math.round((current.progress || 0) * 100);
      const downloaded = Math.min(file.length, (current.progress || 0) * file.length);
      setBuffer(percent, `Baixando… ${percent}% · ${fmtBytes(downloaded)} de ${fmtBytes(file.length)}`);
    } catch {
      /* o próximo tick tenta de novo */
    }
  };

  tick();
  state.progressTimer = setInterval(tick, 1200);
}

function stopProgressPoll() {
  clearInterval(state.progressTimer);
  state.progressTimer = null;
}

/* ---------- legendas ---------- */

function prefLang() {
  try {
    return localStorage.getItem(SUBS_PREF) || '';
  } catch {
    return '';
  }
}

function setPrefLang(lang) {
  try {
    if (lang) localStorage.setItem(SUBS_PREF, lang);
  } catch {
    /* armazenamento bloqueado */
  }
}

function subTrackState(track) {
  if (state.subsTrack === track.track) return 'ativo';
  if (track.state === 'done') return 'pronta';
  if (track.state === 'running') return 'extraindo…';
  if (track.state === 'queued') return 'na fila';
  if (track.state === 'error') return 'erro';
  return 'extrair';
}

function renderSubsMenu() {
  if (!state.subs.length) {
    els.subsMenu.classList.add('hidden');
    els.subsBtn.classList.add('hidden');
    return;
  }

  els.subsMenu.innerHTML = '';
  const off = document.createElement('button');
  off.type = 'button';
  off.innerHTML = '<span>Desligadas</span><span class="subs-state">—</span>';
  off.classList.toggle('active', state.subsTrack === null);
  off.addEventListener('click', () => {
    detachSubs();
    renderSubsMenu();
    els.subsBtn.classList.remove('on');
  });
  els.subsMenu.appendChild(off);

  for (const track of state.subs) {
    const row = document.createElement('button');
    row.type = 'button';
    row.disabled = !track.supported;
    row.classList.toggle('active', state.subsTrack === track.track);

    const name = document.createElement('span');
    name.textContent = track.label;
    const status = document.createElement('span');
    const label = subTrackState(track);
    status.className = `subs-state${label === 'pronta' || label === 'ativo' ? ' done' : ''}${
      label === 'erro' ? ' error' : ''}`;
    status.textContent = label;

    row.append(name, status);
    row.addEventListener('click', () => selectSubs(track));
    els.subsMenu.appendChild(row);
  }
}

function toggleSubsMenu(force) {
  if (!state.subs.length) return;
  state.subsOpen = force ?? !state.subsOpen;
  els.subsMenu.classList.toggle('hidden', !state.subsOpen);
  els.subsBtn.setAttribute('aria-expanded', String(state.subsOpen));
}

function clearSubsTracks() {
  for (const node of [...els.video.querySelectorAll('track')]) node.remove();
  for (const track of els.video.textTracks) track.mode = 'disabled';
}

function detachSubs() {
  stopSubsPoll();
  state.subsTrack = null;
  clearSubsTracks();
}

function applySubsMode() {
  const show = state.subsTrack !== null;
  for (const track of els.video.textTracks) track.mode = show ? 'showing' : 'disabled';
}

function attachSubs(hash, file, track) {
  stopSubsPoll();
  clearSubsTracks();

  const el = document.createElement('track');
  el.kind = 'subtitles';
  el.label = track.label;
  el.srclang = track.lang || 'und';
  el.src = `/api/subs/${hash}/${file.idx}/${track.track}.vtt`;
  el.default = true;
  el.addEventListener('load', applySubsMode);
  els.video.appendChild(el);

  state.subsTrack = track.track;
  track.state = 'done';
  setPrefLang(track.lang);
  applySubsMode();
  renderSubsMenu();
  els.subsBtn.classList.add('on');
}

function resetSubs() {
  stopSubsPoll();
  state.subs = [];
  state.subsTrack = null;
  state.subsOpen = false;
  clearSubsTracks();
  els.subsBtn.classList.add('hidden');
  els.subsBtn.classList.remove('on');
  els.subsBtn.setAttribute('aria-expanded', 'false');
  els.subsBtn.textContent = 'Legendas';
  els.subsMenu.classList.add('hidden');
  els.subsMenu.innerHTML = '';
}

function stopSubsPoll() {
  clearInterval(state.subsTimer);
  state.subsTimer = null;
}

async function loadSubs(hash, file) {
  resetSubs();
  if (!state.canRemux) return;

  try {
    const res = await fetch(`/api/subs/${hash}/${file.idx}`);
    const data = await res.json();
    if (!res.ok || !Array.isArray(data.tracks) || !data.tracks.length) return;
    if (!state.currentPlay || state.currentPlay.file.idx !== file.idx) return;

    state.subs = data.tracks;
    els.subsBtn.textContent = `Legendas · ${data.tracks.length}`;
    els.subsBtn.classList.remove('hidden');
    renderSubsMenu();

    const pref = prefLang();
    const ready = pref
      ? state.subs.find((track) => track.supported && track.lang === pref && track.state === 'done')
      : null;
    if (ready) attachSubs(hash, file, ready);
  } catch {
    /* arquivo sem faixas ou rede fora */
  }
}

async function selectSubs(track) {
  if (!state.currentPlay || !track.supported) return;
  const { hash, file } = state.currentPlay;

  toggleSubsMenu(false);

  if (track.state === 'done') {
    attachSubs(hash, file, track);
    return;
  }

  track.state = 'queued';
  renderSubsMenu();
  els.playerStatus.textContent = `Extraindo legenda: ${track.label}`;

  try {
    const res = await fetch(`/api/subs/${hash}/${file.idx}/${track.track}/prepare`, {
      method: 'POST',
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'falha ao extrair a legenda');

    if (data.state === 'done') {
      attachSubs(hash, file, track);
      return;
    }
    pollSubs(hash, file, track);
  } catch (err) {
    track.state = 'error';
    renderSubsMenu();
    els.playerStatus.textContent = `Legenda: ${err.message}`;
  }
}

function pollSubs(hash, file, track) {
  stopSubsPoll();

  const tick = async () => {
    if (!state.currentPlay || state.currentPlay.file.idx !== file.idx) {
      stopSubsPoll();
      return;
    }

    try {
      const res = await fetch(`/api/subs/${hash}/${file.idx}/${track.track}/status`);
      const data = await res.json();

      if (data.state === 'done') {
        stopSubsPoll();
        attachSubs(hash, file, track);
        els.playerStatus.textContent = `Legenda ativa: ${track.label}`;
        return;
      }
      if (data.state === 'error') {
        stopSubsPoll();
        track.state = 'error';
        renderSubsMenu();
        els.playerStatus.textContent = `Legenda: ${data.error || 'falha na extração'}`;
        return;
      }

      track.state = data.state;
      const percent = Math.round(data.percent || 0);
      const eta = data.etaSeconds ? ` · ~${fmtEta(data.etaSeconds)}` : '';
      els.playerStatus.textContent =
        `Extraindo legenda… ${percent}%${eta} (baixa o episódio inteiro uma vez)`;
      renderSubsMenu();
    } catch (err) {
      stopSubsPoll();
      els.playerStatus.textContent = `Legenda: ${err.message}`;
    }
  };

  tick();
  state.subsTimer = setInterval(tick, 1200);
}

function closePlayer() {
  stopPolling();
  stopRemuxPoll();
  stopProgressPoll();
  resetSubs();
  hideBuffer();
  destroyHls();
  state.currentPlay = null;
  els.video.pause();
  els.video.removeAttribute('src');
  els.video.load();
  els.player.classList.add('hidden');
  document.body.classList.remove('locked');
}

/* ---------- AnimeFire: índice de episódios HLS ---------- */

function openAf() {
  showView('af');
  renderAf();
}

function renderAf() {
  const inAnime = Boolean(state.af.anime);
  els.afSearchBox.classList.toggle('hidden', inAnime);
  els.afAnime.classList.toggle('hidden', !inAnime);
}

function afCard(item) {
  const card = document.createElement('button');
  card.type = 'button';
  card.className = 'poster af-card';
  card.innerHTML = `
    <div class="poster-img" style="background-image:url('${escapeHtml(item.cover)}')">
      ${item.audio ? `<span class="af-badge">${escapeHtml(item.audio)}</span>` : ''}
    </div>
    <span class="poster-title">${escapeHtml(item.title)}</span>
    <span class="poster-sub">${escapeHtml([
      item.year,
      item.status === 'airing' ? 'em exibição' : item.status === 'completed' ? 'completo' : '',
    ].filter(Boolean).join(' · '))}</span>`;
  card.addEventListener('click', () => afOpenAnime(item.id));
  return card;
}

async function afSearch(query, page = 1) {
  const q = String(query || '').trim();
  if (!q) return;

  state.af.query = q;
  state.af.page = page;
  state.af.anime = null;
  state.af.detail = null;
  state.af.season = null;
  renderAf();
  els.afStatus.textContent = 'Buscando no AnimeFire…';
  els.afResults.innerHTML = '';
  els.afPager.innerHTML = '';

  try {
    const res = await fetch(`/api/animefire/search?q=${encodeURIComponent(q)}&page=${page}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'falha na busca');
    if (state.af.query !== q || state.af.page !== page) return;

    state.af.results = data.results || [];
    state.af.pages = data.pages || 1;
    els.afStatus.textContent = state.af.results.length
      ? `${data.total || state.af.results.length} anime(s) · página ${data.page} de ${data.pages}`
      : 'Nada encontrado.';

    for (const item of state.af.results) els.afResults.appendChild(afCard(item));
    renderAfPager();
  } catch (err) {
    els.afStatus.textContent = err.message;
  }
}

function renderAfPager() {
  els.afPager.innerHTML = '';
  const { page, pages, query } = state.af;
  if (!pages || pages <= 1) return;

  const prev = document.createElement('button');
  prev.type = 'button';
  prev.className = 'ghost';
  prev.textContent = '← Anterior';
  prev.disabled = page <= 1;
  prev.addEventListener('click', () => afSearch(query, page - 1));

  const label = document.createElement('span');
  label.className = 'muted';
  label.textContent = `${page} / ${pages}`;

  const next = document.createElement('button');
  next.type = 'button';
  next.className = 'ghost';
  next.textContent = 'Próxima →';
  next.disabled = page >= pages;
  next.addEventListener('click', () => afSearch(query, page + 1));

  els.afPager.append(prev, label, next);
}

async function afOpenAnime(id) {
  state.af.anime = { id };
  state.af.detail = null;
  state.af.season = null;
  renderAf();
  els.afHead.classList.add('hidden');
  els.afHead.innerHTML = '';
  els.afSeasonTabs.innerHTML = '';
  els.afEpisodeMeta.textContent = '';
  els.afEpisodes.innerHTML = '<p class="status">Carregando episódios…</p>';

  try {
    const res = await fetch(`/api/animefire/anime/${encodeURIComponent(id)}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'falha ao carregar o anime');
    if (state.af.anime?.id !== id) return;

    state.af.detail = data;
    renderAfAnime();
  } catch (err) {
    els.afEpisodes.innerHTML = '';
    els.afEpisodeMeta.textContent = err.message;
  }
}

function afSeasons(detail) {
  const seen = new Map();
  for (const ep of detail.episodes || []) {
    const number = ep.season ?? 1;
    if (!seen.has(number)) {
      const meta = (detail.seasons || []).find((season) => season.number === number);
      seen.set(number, { number, title: meta?.title || '' });
    }
  }
  return [...seen.values()].sort((a, b) => a.number - b.number);
}

function renderAfAnime() {
  const detail = state.af.detail;
  if (!detail) return;

  const seasons = afSeasons(detail);
  if (state.af.season === null || !seasons.some((season) => season.number === state.af.season)) {
    state.af.season = seasons.length ? seasons[0].number : 1;
  }

  els.afHead.classList.remove('hidden');
  els.afHead.innerHTML = `
    <div class="anime-cover" style="background-image:url('${escapeHtml(detail.cover)}')"></div>
    <div class="anime-info">
      <h2>${escapeHtml(detail.title)}</h2>
      <p class="muted">${escapeHtml([
        detail.score ? `${detail.score.toFixed(1)} ★` : '',
        detail.year,
        detail.audio,
        detail.status === 'airing' ? 'em exibição' : detail.status === 'completed' ? 'completo' : '',
      ].filter(Boolean).join(' · '))}</p>
      <div class="chips">
        ${(detail.genres || []).map((genre) => `<span class="chip">${escapeHtml(genre)}</span>`).join('')}
      </div>
      <p class="anime-desc">${escapeHtml(detail.synopsis || '')}</p>
    </div>`;

  renderAfEpisodes();
}

function renderAfEpisodes() {
  const detail = state.af.detail;
  if (!detail) return;

  const seasons = afSeasons(detail);
  const season = state.af.season;
  const eps = (detail.episodes || [])
    .filter((ep) => (ep.season ?? 1) === season)
    .sort((a, b) => a.number - b.number);

  els.afSeasonTabs.innerHTML = '';
  for (const entry of seasons) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `season-tab${entry.number === season ? ' active' : ''}`;
    button.textContent = `T${entry.number}`;
    button.addEventListener('click', () => {
      state.af.season = entry.number;
      renderAfEpisodes();
    });
    els.afSeasonTabs.appendChild(button);
  }

  els.afEpisodeMeta.textContent = `Temporada ${season} · ${eps.length} episódio(s)`;
  els.afEpisodes.innerHTML = '';

  if (!eps.length) {
    els.afEpisodes.innerHTML = '<p class="status">Nenhum episódio nesta temporada.</p>';
    return;
  }

  for (const ep of eps) {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'ep-card';
    card.innerHTML = `
      <span class="ep-thumb" style="background-image:url('${escapeHtml(ep.still || detail.cover || '')}')">
        <span class="ep-play">▶</span>
      </span>
      <span class="ep-label">Ep. ${ep.number}</span>
      ${ep.title ? `<span class="ep-title">${escapeHtml(ep.title)}</span>` : ''}`;
    card.addEventListener('click', () => afPlayEpisode(ep));
    els.afEpisodes.appendChild(card);
  }
}

function destroyHls() {
  if (!state.hls) return;
  try {
    state.hls.destroy();
  } catch {
    /* já destruído */
  }
  state.hls = null;
}

async function afPlayEpisode(ep) {
  stopPolling();
  stopRemuxPoll();
  stopProgressPoll();
  hideBuffer();
  resetSubs();
  destroyHls();
  state.currentPlay = null;

  els.player.classList.remove('hidden');
  document.body.classList.add('locked');
  els.playerTitle.textContent = `EP ${ep.number} · ${ep.title || 'Episódio'}`;
  els.playerMeta.textContent = [state.af.detail?.title || '', ep.audio].filter(Boolean).join(' · ');
  els.playerStatus.textContent = 'Carregando stream…';
  els.files.innerHTML = '';
  els.video.removeAttribute('src');
  els.video.load();

  try {
    const res = await fetch(`/api/animefire/episode/${encodeURIComponent(ep.id)}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'falha ao abrir o episódio');

    state.af.episode = data;
    const online = (data.streams || []).filter((stream) => stream.src && !stream.offline);
    if (!online.length) {
      els.playerStatus.textContent = 'Sem stream disponível para este episódio.';
      return;
    }

    const preferred = online.find((stream) => stream.audio === 'dublado') || online[0];
    afStartStream(data, preferred.audio);
  } catch (err) {
    els.playerStatus.textContent = err.message;
  }
}

/** Abre o episódio no player: faixas de áudio em `#files`, HLS via hls.js. */
function afStartStream(data, audio) {
  const online = (data.streams || []).filter((stream) => stream.src && !stream.offline);
  const stream = online.find((item) => item.audio === audio) || online[0];
  if (!stream) return;

  destroyHls();
  stopRemuxPoll();
  stopProgressPoll();
  hideBuffer();
  els.video.pause();
  els.video.removeAttribute('src');
  els.video.load();

  state.currentPlay = { kind: 'hls', episode: data, audio: stream.audio };
  els.playerStatus.textContent = '';
  els.playerMeta.textContent = [
    state.af.detail?.title || data.anime?.title || '',
    `EP ${data.number}`,
    data.title || '',
    stream.audio,
  ].filter(Boolean).join(' · ');

  els.files.innerHTML = '';
  const list = document.createElement('div');
  list.className = 'file-list';
  for (const item of online) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = item.audio;
    if (item.audio === stream.audio) button.classList.add('active');
    button.addEventListener('click', () => afStartStream(data, item.audio));
    list.appendChild(button);
  }

  const qualityLabel = document.createElement('label');
  qualityLabel.className = 'af-quality';
  qualityLabel.innerHTML = 'Qualidade <select id="af-quality"><option value="-1">Auto</option></select>';
  els.files.append(list, qualityLabel);
  const qualitySelect = qualityLabel.querySelector('select');
  qualitySelect.addEventListener('change', () => {
    if (state.hls) state.hls.currentLevel = Number(qualitySelect.value);
  });

  const src = stream.src;

  if (window.Hls && window.Hls.isSupported()) {
    const hls = new window.Hls({ maxBufferLength: 30 });
    state.hls = hls;
    hls.loadSource(src);
    hls.attachMedia(els.video);

    hls.on(window.Hls.Events.MANIFEST_PARSED, () => {
      els.playerStatus.textContent = '';
      const levels = hls.levels || [];
      qualitySelect.innerHTML = '<option value="-1">Auto</option>' + levels
        .map((level, index) => {
          const label = level.height ? `${level.height}p` : `${Math.round(level.bitrate / 1000)}k`;
          return `<option value="${index}">${label}</option>`;
        })
        .join('');
      els.video.play().catch(() => {});
    });

    let retries = 0;
    hls.on(window.Hls.Events.ERROR, (_event, info) => {
      if (!info.fatal) return;
      if (retries < 2) {
        retries += 1;
        if (info.type === window.Hls.ErrorTypes.NETWORK_ERROR) hls.startLoad();
        else if (info.type === window.Hls.ErrorTypes.MEDIA_ERROR) hls.recoverMediaError();
        else els.playerStatus.textContent = `Erro no stream (${info.details || 'desconhecido'})`;
        return;
      }
      els.playerStatus.textContent = `Erro no stream (${info.details || 'desconhecido'})`;
    });
    return;
  }

  if (els.video.canPlayType('application/vnd.apple.mpegurl')) {
    els.video.src = src;
    els.video.play().catch(() => {});
    return;
  }

  els.playerStatus.textContent = 'HLS não suportado neste navegador.';
}

/* ---------- eventos ---------- */

els.searchForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const query = els.searchInput.value.trim();
  if (!query) return;

  state.anime = null;
  state.episode = null;
  state.season = null;
  state.pages = 1;
  showView('browse');
  renderBrowseMode();
  renderAnimeHead(null);
  els.browseQ.value = query;
  searchReleases(query);
});

els.browseForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const query = els.browseQ.value.trim();
  if (query) searchReleases(query);
});

els.browseCat.addEventListener('change', () => {
  state.category = els.browseCat.value;
  if (state.query) searchReleases(state.query);
});

els.filters.addEventListener('click', (event) => {
  const button = event.target.closest('button');
  if (!button) return;

  if (button.dataset.filter) {
    state.filter = button.dataset.filter;
    updateToolbar();
    renderReleases();
  }
  if (button.dataset.sort) {
    state.sort = button.dataset.sort;
    updateToolbar();
    renderReleases();
  }
});

els.backBtn.addEventListener('click', () => {
  state.anime = null;
  state.episode = null;
  state.season = null;
  showView('home');
});

els.episodesBack.addEventListener('click', () => {
  state.episode = null;
  renderEpisodeView();
});

els.logo.addEventListener('click', loadHome);
els.homeBtn.addEventListener('click', loadHome);
els.afBtn.addEventListener('click', openAf);
els.afForm.addEventListener('submit', (event) => {
  event.preventDefault();
  afSearch(els.afQ.value, 1);
});
els.afBack.addEventListener('click', () => {
  state.af.anime = null;
  state.af.detail = null;
  state.af.season = null;
  renderAf();
});
els.afTopBack.addEventListener('click', () => showView('home'));
els.closePlayer.addEventListener('click', closePlayer);
els.subsBtn.addEventListener('click', () => toggleSubsMenu());

document.addEventListener('click', (event) => {
  if (!state.subsOpen) return;
  if (els.subsMenu.contains(event.target) || els.subsBtn.contains(event.target)) return;
  toggleSubsMenu(false);
});

els.player.addEventListener('click', (event) => {
  if (event.target === els.player) closePlayer();
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !els.player.classList.contains('hidden')) closePlayer();
});

els.video.addEventListener('playing', () => {
  hideBuffer();
  stopProgressPoll();
});

els.video.addEventListener('waiting', () => {
  if (!state.currentPlay || !els.video.getAttribute('src')) return;
  setBuffer(0, 'Carregando mais…');
  if (els.video.currentSrc.includes('/api/stream/')) {
    watchProgress(state.currentPlay.hash, state.currentPlay.file);
  }
});

els.video.addEventListener('error', () => {
  if (!els.video.getAttribute('src')) return;
  if (state.currentPlay?.kind === 'hls') return; // hls.js trata os erros do HLS
  stopRemuxPoll();
  stopProgressPoll();
  hideBuffer();
  els.playerStatus.textContent =
    'Formato não suportado pelo navegador. Instale o ffmpeg e recarregue a página.';
});

fetch('/api/health')
  .then((res) => res.json())
  .then((data) => { state.canRemux = Boolean(data.ffmpeg); })
  .catch(() => { state.canRemux = false; });

loadHome();
