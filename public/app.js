const $ = (selector) => document.querySelector(selector);

// Em GitHub Pages o backend fica no Worker (config.js define a base).
const API_BASE = String(window.ANIME_DESK_API || '').replace(/\/+$/, '');
const apiUrl = (path) => `${API_BASE}${path}`;

// Favoritos e "continuar assistindo" vivem no localStorage (public/library.js).
const lib = window.AnimeDeskLibrary || null;

const els = {
  hero: $('#hero'),
  libraryRows: $('#library-rows'),
  genreBar: $('#genre-bar'),
  rows: $('#rows'),
  homeStatus: $('#home-status'),
  homeView: $('#home-view'),
  browseView: $('#browse-view'),
  browseTitle: $('#browse-title'),
  browseForm: $('#browse-form'),
  browseQ: $('#browse-q'),
  browseGenre: $('#browse-genre'),
  browseAudio: $('#browse-audio'),
  browseStatus: $('#browse-status'),
  browseGrid: $('#browse-grid'),
  browsePager: $('#browse-pager'),
  backBtn: $('#back-btn'),
  listView: $('#list-view'),
  listBtn: $('#list-btn'),
  listBack: $('#list-back'),
  listResume: $('#list-resume'),
  listFavorites: $('#list-favorites'),
  listResumeCount: $('#list-resume-count'),
  listFavCount: $('#list-fav-count'),
  authBtn: $('#auth-btn'),
  authView: $('#auth-view'),
  authBack: $('#auth-back'),
  authGuest: $('#auth-guest'),
  authProfile: $('#auth-profile'),
  authTabLogin: $('#auth-tab-login'),
  authTabRegister: $('#auth-tab-register'),
  authForm: $('#auth-form'),
  authName: $('#auth-name'),
  authPassword: $('#auth-password'),
  authConfirmField: $('#auth-confirm-field'),
  authPassword2: $('#auth-password2'),
  authStatus: $('#auth-status'),
  authSubmit: $('#auth-submit'),
  authForgot: $('#auth-forgot'),
  authHint: $('#auth-hint'),
  profileAvatar: $('#profile-avatar'),
  profileName: $('#profile-name'),
  profileSince: $('#profile-since'),
  profileStats: $('#profile-stats'),
  authProfileStatus: $('#auth-profile-status'),
  authListBtn: $('#auth-list-btn'),
  authLogout: $('#auth-logout'),
  mangaBtn: $('#manga-btn'),
  nsfwBtn: $('#nsfw-btn'),
  mangaView: $('#manga-view'),
  mangaBack: $('#manga-back'),
  mangaContinue: $('#manga-continue'),
  mangaContinueRow: $('#manga-continue-row'),
  mangaContinueCount: $('#manga-continue-count'),
  mangaForm: $('#manga-form'),
  mangaQ: $('#manga-q'),
  mangaHost: $('#manga-host'),
  mangaGenre: $('#manga-genre'),
  mangaType: $('#manga-type'),
  mangaStatus: $('#manga-status'),
  mangaSort: $('#manga-sort'),
  mangaStatusText: $('#manga-status-text'),
  mangaGrid: $('#manga-grid'),
  mangaPager: $('#manga-pager'),
  mangaWorkView: $('#manga-work-view'),
  mangaWorkBack: $('#manga-work-back'),
  mangaWorkHead: $('#manga-work-head'),
  mangaChapters: $('#manga-chapters'),
  mangaChaptersMeta: $('#manga-chapters-meta'),
  mangaWorkStatus: $('#manga-work-status'),
  reader: $('#reader'),
  readerClose: $('#reader-close'),
  readerPrev: $('#reader-prev'),
  readerNext: $('#reader-next'),
  readerBody: $('#reader-body'),
  readerStatus: $('#reader-status'),
  animeView: $('#anime-view'),
  animeBack: $('#anime-back'),
  animeHead: $('#anime-head'),
  episodeView: $('#episode-view'),
  seasonTabs: $('#season-tabs'),
  episodes: $('#episodes'),
  episodeMeta: $('#episode-meta'),
  episodeStatus: $('#episode-status'),
  commentsForm: $('#comments-form'),
  commentName: $('#comment-name'),
  commentText: $('#comment-text'),
  commentSubmit: $('#comment-submit'),
  commentsStatus: $('#comments-status'),
  commentsList: $('#comments-list'),
  commentsCount: $('#comments-count'),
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
  searchForm: $('#search-form'),
  searchInput: $('#q'),
  logo: $('#logo'),
  homeBtn: $('#home-btn'),
};

const HERO_INTERVAL = 9000;
const AUDIO_PREF = 'anime-desk-audio';
// Chave nova: o build anterior guardava o estado invertido (ON = mostrar), então
// o valor antigo é descartado para todo mundo voltar ao padrão (esconder).
const NSFW_PREF = 'anime-desk-nsfw-v2';
const NSFW_PREF_LEGACY = 'anime-desk-nsfw';

// Sistema NSFW (filtro) vem ativo por padrão e esconde o conteúdo adulto;
// só o valor explícito '0' desliga (aí o conteúdo adulto aparece).
function readNsfwPref() {
  try {
    localStorage.removeItem(NSFW_PREF_LEGACY);
    const raw = localStorage.getItem(NSFW_PREF);
    return raw === null ? true : raw !== '0';
  } catch {
    return true;
  }
}

function saveNsfwPref(on) {
  try {
    localStorage.setItem(NSFW_PREF, on ? '1' : '0');
  } catch {
    /* storage indisponível */
  }
}

// Host de mangás (nexus | mangalivre), lembrado entre visitas.
const MANGA_HOSTS = ['nexus', 'mangalivre'];
const MANGA_HOST_PREF = 'anime-desk-manga-host';
function readMangaHostPref() {
  try {
    const raw = localStorage.getItem(MANGA_HOST_PREF);
    return MANGA_HOSTS.includes(raw) ? raw : 'nexus';
  } catch {
    return 'nexus';
  }
}
function saveMangaHostPref(host) {
  try {
    localStorage.setItem(MANGA_HOST_PREF, MANGA_HOSTS.includes(host) ? host : 'nexus');
  } catch {
    /* storage indisponível */
  }
}

function readAudioPref() {
  try {
    return localStorage.getItem(AUDIO_PREF) || '';
  } catch {
    return '';
  }
}

function saveAudioPref(audio) {
  try {
    localStorage.setItem(AUDIO_PREF, audio);
  } catch {
    /* storage indisponível */
  }
}

const state = {
  home: null,
  heroIndex: 0,
  heroTimer: null,
  returnTo: 'home',
  browse: { q: '', genre: '', audio: '', page: 1, pages: 0, total: 0 },
  anime: null,
  season: null,
  pendingPlay: null,
  hls: null,
  currentPlay: null,
  lastSaveAt: 0,
  audioPref: readAudioPref(),
  nsfwEnabled: readNsfwPref(),
  comments: [],
  commentsAnimeId: null,
  auth: { token: '', profile: null, mode: 'login', busy: false },
  manga: { host: readMangaHostPref(), q: '', genre: '', type: '', status: '', sort: 'recent', page: 1, pages: 0, total: 0, loaded: false },
  mangaGenres: [],
  mangaWork: null,
  mangaReturn: 'manga',
  mangaScrollY: 0,
  pendingChapter: null,
  chapter: null,
  readerRestoring: false,
  readerToken: 0,
};

/* ---------- utilidades ---------- */

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[ch]));
}

function statusLabel(status) {
  if (status === 'airing') return 'em exibição';
  if (status === 'completed') return 'completo';
  return '';
}

function cardSub(item) {
  return [item.year, statusLabel(item.status), item.audio].filter(Boolean).join(' · ');
}

/* ---------- navegação ---------- */

function showView(name, { keepScroll = false } = {}) {
  els.homeView.classList.toggle('hidden', name !== 'home');
  els.browseView.classList.toggle('hidden', name !== 'browse');
  els.listView.classList.toggle('hidden', name !== 'list');
  els.animeView.classList.toggle('hidden', name !== 'anime');
  els.authView.classList.toggle('hidden', name !== 'auth');
  els.mangaView.classList.toggle('hidden', name !== 'manga');
  els.mangaWorkView.classList.toggle('hidden', name !== 'manga-work');
  els.mangaBtn.classList.toggle('active', name === 'manga' || name === 'manga-work');
  els.authBtn.classList.toggle('active', name === 'auth');
  els.listBtn.classList.toggle('active', name === 'list');
  syncGenreChips();
  if (name === 'home') {
    renderLibraryRows();
    startHeroTimer();
  } else {
    stopHeroTimer();
  }
  if (name === 'list') renderListView();
  if (!keepScroll) window.scrollTo({ top: 0, behavior: 'auto' });
}

function goHome() {
  showView('home');
  if (state.home) renderHome();
  else loadHome();
}

function openList() {
  showView('list');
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
    const res = await fetch(apiUrl('/api/home'));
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
  renderLibraryRows();
  renderGenreBar();
  renderHero();
  renderRows();
  startHeroTimer();
}

function renderHero() {
  const items = state.home?.hero || [];
  if (!items.length) {
    els.hero.classList.add('hidden');
    els.hero.innerHTML = '';
    return;
  }
  els.hero.classList.remove('hidden');

  state.heroIndex = ((state.heroIndex % items.length) + items.length) % items.length;

  const slides = items.map((item, index) => {
    const backdrop = item.backdrop || item.cover || '';
    const meta = [item.year, statusLabel(item.status), item.audio].filter(Boolean).join(' · ');
    const active = index === state.heroIndex;
    return `
      <div class="hero-slide${active ? ' active' : ''}" data-slide="${index}"${active ? '' : ' inert'} aria-hidden="${active ? 'false' : 'true'}"
        style="background-image:
          linear-gradient(90deg, rgba(5,6,10,.96) 0%, rgba(5,6,10,.78) 34%, rgba(5,6,10,.18) 70%, rgba(5,6,10,0) 100%),
          linear-gradient(180deg, rgba(5,6,10,.02) 0%, rgba(5,6,10,.22) 42%, rgba(5,6,10,.86) 88%, rgba(5,6,10,.98) 100%),
          url('${escapeHtml(backdrop)}')">
        <div class="hero-content">
          <p class="kicker">Destaque</p>
          <h2>${escapeHtml(item.title)}</h2>
          <p class="hero-meta">${escapeHtml(meta || '—')}</p>
          <p class="hero-desc">${escapeHtml(item.synopsis || '')}</p>
          <div class="hero-actions">
            <button class="primary" type="button" data-hero-play="${index}">Ver episódios</button>
            ${item.firstEpisode ? `<button class="ghost" type="button" data-hero-first="${index}">Assistir ep. 1</button>` : ''}
          </div>
        </div>
      </div>`;
  }).join('');

  const many = items.length > 1;

  els.hero.innerHTML = `
    ${slides}
    ${many ? `
      <div class="hero-navs">
        <button type="button" class="hero-nav hero-prev" data-hero-dir="-1" aria-label="Destaque anterior">‹</button>
        <button type="button" class="hero-nav hero-next" data-hero-dir="1" aria-label="Próximo destaque">›</button>
      </div>` : ''}
    <div class="hero-dots">
      ${items.map((_, index) => `
        <button type="button" class="dot${index === state.heroIndex ? ' active' : ''}"
          data-dot="${index}" aria-label="Destaque ${index + 1}"></button>`).join('')}
    </div>`;

  els.hero.querySelectorAll('[data-hero-play]').forEach((button) => {
    button.addEventListener('click', () => openAnime(items[Number(button.dataset.heroPlay)].id, 'home'));
  });

  els.hero.querySelectorAll('[data-hero-first]').forEach((button) => {
    button.addEventListener('click', () => {
      const item = items[Number(button.dataset.heroFirst)];
      if (!item.firstEpisode) return;
      openAnime(item.id, 'home', {
        episode: { id: item.firstEpisode.id, season: item.firstEpisode.season, number: item.firstEpisode.number },
      });
    });
  });

  els.hero.querySelectorAll('[data-hero-dir]').forEach((button) => {
    button.addEventListener('click', () => stepHero(Number(button.dataset.heroDir)));
  });

  els.hero.querySelectorAll('[data-dot]').forEach((dot) => {
    dot.addEventListener('click', () => showHero(Number(dot.dataset.dot)));
  });
}

/** Troca o slide ativo com crossfade (sem reconstruir o DOM) e reinicia o timer. */
function showHero(index, { restart = true } = {}) {
  const items = state.home?.hero || [];
  if (!items.length) return;

  const total = items.length;
  const next = ((index % total) + total) % total;
  state.heroIndex = next;

  els.hero.querySelectorAll('.hero-slide').forEach((slide, slideIndex) => {
    const active = slideIndex === next;
    slide.classList.toggle('active', active);
    slide.inert = !active;
    slide.setAttribute('aria-hidden', active ? 'false' : 'true');
  });

  els.hero.querySelectorAll('[data-dot]').forEach((dot, dotIndex) => {
    dot.classList.toggle('active', dotIndex === next);
  });

  if (restart) startHeroTimer();
}

function stepHero(direction) {
  if (!state.home?.hero?.length) return;
  showHero(state.heroIndex + direction);
}

function startHeroTimer() {
  stopHeroTimer();
  if (!state.home?.hero?.length) return;
  if (els.homeView.classList.contains('hidden')) return;

  state.heroTimer = setInterval(() => {
    if (!state.home?.hero?.length) return;
    if (els.player && !els.player.classList.contains('hidden')) return;
    showHero(state.heroIndex + 1, { restart: false });
  }, HERO_INTERVAL);
}

function stopHeroTimer() {
  clearInterval(state.heroTimer);
  state.heroTimer = null;
}

function renderGenreBar() {
  const genres = state.home?.genres || [];
  els.genreBar.innerHTML = '';
  if (!genres.length) {
    els.genreBar.classList.add('hidden');
    return;
  }
  els.genreBar.classList.remove('hidden');

  const makeChip = (label, genre, onClick) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'genre-chip';
    button.dataset.genre = genre;
    button.textContent = label;
    button.addEventListener('click', onClick);
    return button;
  };

  els.genreBar.appendChild(makeChip('Todos', '', () => openBrowse({})));
  for (const genre of genres) {
    els.genreBar.appendChild(makeChip(genre, genre, () => openBrowse({ genre })));
  }
  syncGenreChips();
}

function syncGenreChips() {
  const active = els.browseView.classList.contains('hidden') ? null : state.browse.genre;
  els.genreBar.querySelectorAll('.genre-chip').forEach((chip) => {
    chip.classList.toggle('active', active !== null && chip.dataset.genre === active);
  });
}

function renderRows() {
  els.rows.innerHTML = '';

  for (const section of state.home?.rows || []) {
    if (!section.items.length) continue;

    const row = document.createElement('section');
    row.className = 'row';

    const head = document.createElement('div');
    head.className = 'row-head';
    head.innerHTML = `
      <h3>${escapeHtml(section.title)}${section.sub ? `<span class="row-sub">${escapeHtml(section.sub)}</span>` : ''}</h3>
      <div class="row-nav">
        <button type="button" data-dir="-1" aria-label="Anterior">‹</button>
        <button type="button" data-dir="1" aria-label="Próximo">›</button>
      </div>`;

    const track = document.createElement('div');
    track.className = 'track';
    for (const item of section.items) track.appendChild(posterCard(item, 'home'));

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

function posterCard(item, from = 'home') {
  const slot = document.createElement('div');
  slot.className = 'poster-slot';

  const card = document.createElement('button');
  card.type = 'button';
  card.className = 'poster';

  const sub = item.kind === 'episode'
    ? [item.number ? `Ep. ${item.number}` : '', item.audio].filter(Boolean).join(' · ')
    : cardSub(item);

  card.innerHTML = `
    <div class="poster-img" style="background-image:url('${escapeHtml(item.cover || '')}')">
      ${item.kind === 'episode' ? `<span class="poster-score">EP ${escapeHtml(item.number)}</span>` : ''}
      <span class="poster-play" aria-hidden="true">▶</span>
    </div>
    <span class="poster-title">${escapeHtml(item.title)}</span>
    <span class="poster-sub">${escapeHtml(sub)}</span>`;

  card.addEventListener('click', () => {
    if (item.kind === 'episode') openEpisodeFromCard(item);
    else openAnime(item.id, from);
  });
  slot.appendChild(card);

  if (item.kind !== 'episode' && lib) slot.appendChild(favoriteButton(item));
  return slot;
}

/* ---------- favoritos e continuar assistindo ---------- */

function favoriteButton(item) {
  const button = document.createElement('button');
  button.type = 'button';
  const sync = (on) => {
    button.className = `fav-btn${on ? ' active' : ''}`;
    button.setAttribute('aria-pressed', String(on));
    button.setAttribute('aria-label', on ? 'Remover dos favoritos' : 'Adicionar aos favoritos');
    button.textContent = on ? '♥' : '♡';
  };
  sync(lib.isFavorite(item.id));

  button.addEventListener('click', (event) => {
    event.stopPropagation();
    const on = lib.toggleFavorite({
      id: item.id,
      title: item.title,
      cover: item.cover,
      year: item.year,
      status: item.status,
      audio: item.audio,
    });
    sync(on);
    refreshLibraryViews();
  });
  return button;
}

function refreshLibraryViews() {
  renderLibraryRows();
  if (els.listView && !els.listView.classList.contains('hidden')) renderListView();
}

function buildLibraryRow(title, sub, nodes) {
  const row = document.createElement('section');
  row.className = 'row';

  const head = document.createElement('div');
  head.className = 'row-head';
  head.innerHTML = `<h3>${escapeHtml(title)}${sub ? `<span class="row-sub">${escapeHtml(sub)}</span>` : ''}</h3>`;

  const track = document.createElement('div');
  track.className = 'track';
  for (const node of nodes) track.appendChild(node);

  row.append(head, track);
  return row;
}

function continueCard(record) {
  const slot = document.createElement('div');
  slot.className = 'poster-slot';

  const card = document.createElement('button');
  card.type = 'button';
  card.className = 'poster continue-card';

  const pct = lib.progressPercent(record);
  const sub = [
    record.season ? `T${record.season}` : '',
    record.number ? `Ep. ${record.number}` : '',
    pct > 0 ? `${pct}%` : '',
  ].filter(Boolean).join(' · ');

  card.innerHTML = `
    <div class="poster-img" style="background-image:url('${escapeHtml(record.cover || '')}')">
      ${record.number ? `<span class="poster-score">EP ${escapeHtml(record.number)}</span>` : ''}
      ${pct > 0 ? `<span class="continue-pct">${pct}%</span>` : ''}
      <span class="poster-play" aria-hidden="true">▶</span>
      ${pct > 0 ? `<span class="progress-bar"><span style="width:${pct}%"></span></span>` : ''}
    </div>
    <span class="poster-title">${escapeHtml(record.animeTitle || 'Anime')}</span>
    <span class="poster-sub">${escapeHtml(sub || 'Continuar')}</span>`;

  card.addEventListener('click', () => {
    openAnime(record.animeId, 'home', {
      episode: { id: record.episodeId, season: record.season, number: record.number },
    });
  });

  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'remove-btn';
  remove.title = 'Remover de continuar assistindo';
  remove.setAttribute('aria-label', 'Remover de continuar assistindo');
  remove.textContent = '✕';
  remove.addEventListener('click', (event) => {
    event.stopPropagation();
    lib.clearProgress(record.animeId);
    refreshLibraryViews();
  });

  slot.append(card, remove);
  return slot;
}

function renderListView() {
  if (!els.listView) return;

  const progress = lib ? lib.getAllProgress() : [];
  const favorites = lib ? lib.getFavorites() : [];

  const label = (count) => (count ? `${count} anime${count === 1 ? '' : 's'}` : '');
  els.listResumeCount.textContent = label(progress.length);
  els.listFavCount.textContent = label(favorites.length);

  els.listResume.innerHTML = '';
  if (progress.length) {
    for (const rec of progress) els.listResume.appendChild(continueCard(rec));
  } else {
    els.listResume.innerHTML = '<p class="status">Nada em andamento. Abra um episódio e ele aparece aqui.</p>';
  }

  els.listFavorites.innerHTML = '';
  if (favorites.length) {
    for (const item of favorites) els.listFavorites.appendChild(posterCard(item, 'list'));
  } else {
    els.listFavorites.innerHTML = '<p class="status">Nenhum favorito ainda. Toque no ♡ de um anime para guardar aqui.</p>';
  }
}

function renderLibraryRows() {
  const host = els.libraryRows;
  if (!host) return;
  host.innerHTML = '';

  // A home mostra só o que está em andamento; favoritos ficam na aba Minha lista.
  if (lib) {
    const progress = lib.getAllProgress().slice(0, 12);
    if (progress.length) {
      host.appendChild(buildLibraryRow('Continuar assistindo', '', progress.map(continueCard)));
    }
  }

  host.classList.toggle('hidden', !host.children.length);
}

/* ---------- catálogo / busca (AnimeFire) ---------- */

function fillGenreOptions(genres) {
  const current = els.browseGenre.value;
  els.browseGenre.innerHTML = '<option value="">Todos os gêneros</option>' + (genres || [])
    .map((genre) => `<option value="${escapeHtml(genre)}">${escapeHtml(genre)}</option>`)
    .join('');
  if ([...els.browseGenre.options].some((option) => option.value === current)) {
    els.browseGenre.value = current;
  }
}

function openBrowse({ q = '', genre = '', audio = '', page = 1 } = {}) {
  state.browse.q = q;
  state.browse.genre = genre;
  state.browse.audio = audio;
  state.browse.page = page;
  els.browseQ.value = q;
  fillGenreOptions(state.home?.genres || []);
  els.browseGenre.value = genre;
  els.browseAudio.value = audio;
  showView('browse');
  syncGenreChips();
  loadBrowse();
}

async function loadBrowse() {
  const b = state.browse;
  els.browseTitle.textContent = b.q ? `Busca: ${b.q}` : (b.genre || 'Catálogo');
  els.browseStatus.textContent = 'Carregando…';
  els.browseGrid.innerHTML = '';
  els.browsePager.innerHTML = '';

  const params = new URLSearchParams({ page: String(b.page) });
  if (b.q) params.set('q', b.q);
  if (b.genre) params.set('genre', b.genre);
  if (b.audio) params.set('audio', b.audio);

  try {
    const res = await fetch(apiUrl(`/api/browse?${params}`));
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'falha na busca');

    b.page = data.page || 1;
    b.pages = data.pages || 1;
    b.total = data.total || 0;
    if (data.genres?.length) fillGenreOptions(data.genres);

    els.browseStatus.textContent = data.total
      ? `${data.total} anime(s) · página ${b.page} de ${b.pages}`
      : 'Nada encontrado.';

    for (const item of data.results || []) els.browseGrid.appendChild(posterCard(item, 'browse'));
    renderPager();
  } catch (err) {
    els.browseStatus.textContent = `Erro: ${err.message}`;
  }
}

function renderPager() {
  const b = state.browse;
  if (!b.pages || b.pages <= 1) return;
  els.browsePager.innerHTML = '';

  const prev = document.createElement('button');
  prev.type = 'button';
  prev.className = 'ghost';
  prev.textContent = '← Anterior';
  prev.disabled = b.page <= 1;
  prev.addEventListener('click', () => {
    b.page -= 1;
    loadBrowse();
  });

  const label = document.createElement('span');
  label.className = 'muted';
  label.textContent = `${b.page} / ${b.pages}`;

  const next = document.createElement('button');
  next.type = 'button';
  next.className = 'ghost';
  next.textContent = 'Próxima →';
  next.disabled = b.page >= b.pages;
  next.addEventListener('click', () => {
    b.page += 1;
    loadBrowse();
  });

  els.browsePager.append(prev, label, next);
}

/* ---------- página do anime ---------- */

async function openAnime(id, from = 'home', opts = {}) {
  state.returnTo = from;
  state.anime = null;
  state.season = null;
  state.pendingPlay = opts.episode || null;

  showView('anime');
  els.animeHead.classList.add('hidden');
  els.animeHead.innerHTML = '';
  els.seasonTabs.innerHTML = '';
  els.episodes.innerHTML = '';
  els.episodeMeta.textContent = '';
  els.episodeStatus.textContent = 'Carregando episódios…';

  try {
    const res = await fetch(apiUrl(`/api/anime/${encodeURIComponent(id)}`));
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'falha ao carregar o anime');
    state.anime = data;
    renderAnime();
    loadComments(data.id);
  } catch (err) {
    els.episodeStatus.textContent = `Erro: ${err.message}`;
  }
}

function seasonsOf(detail) {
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

function wireAnimeActions(detail) {
  els.animeHead.querySelectorAll('.chip-link').forEach((chip) => {
    chip.addEventListener('click', () => {
      openBrowse({ genre: chip.dataset.genre || '' });
    });
  });

  const favBtn = $('#fav-btn');
  favBtn?.addEventListener('click', () => {
    if (!lib) return;
    const on = lib.toggleFavorite({
      id: detail.id,
      title: detail.title,
      cover: detail.cover,
      year: detail.year,
      status: detail.status,
      audio: detail.audio,
    });
    favBtn.classList.toggle('active', on);
    favBtn.setAttribute('aria-pressed', String(on));
    favBtn.textContent = on ? '♥ Nos favoritos' : '♡ Favoritar';
    refreshLibraryViews();
  });

  $('#resume-btn')?.addEventListener('click', () => {
    if (!lib) return;
    const rec = lib.getProgress(detail.id);
    if (!rec) return;
    const match = (detail.episodes || []).find((ep) => ep.id === rec.episodeId)
      || (detail.episodes || []).find((ep) => ep.season === rec.season && ep.number === rec.number);
    if (!match) return;
    state.season = match.season ?? 1;
    renderEpisodes();
    playEpisode(match);
  });
}

function renderAnime() {
  const detail = state.anime;
  if (!detail) return;

  const alt = Object.entries(detail.titles || {})
    .filter(([key, value]) => key !== 'BR' && value && value !== detail.title)
    .map(([, value]) => value);

  const meta = [
    detail.score ? `${detail.score.toFixed(1)} ★` : '',
    detail.year,
    statusLabel(detail.status),
    detail.audio,
    detail.ageRating ? `${detail.ageRating} anos` : '',
    detail.episodes?.length ? `${detail.episodes.length} eps` : '',
  ].filter(Boolean).join(' · ');

  const favorite = Boolean(lib && lib.isFavorite(detail.id));
  const resume = lib ? lib.getProgress(detail.id) : null;
  const resumePct = resume ? lib.progressPercent(resume) : 0;
  const resumeLabel = resume
    ? `Continuar EP ${resume.number}${resumePct > 0 ? ` · ${resumePct}%` : ''}`
    : '';

  els.animeHead.classList.remove('hidden');
  els.animeHead.innerHTML = `
    <div class="anime-backdrop" style="background-image:url('${escapeHtml(detail.backdrop || detail.cover || '')}')"></div>
    <div class="anime-cover" style="background-image:url('${escapeHtml(detail.cover || '')}')"></div>
    <div class="anime-info">
      <h2>${escapeHtml(detail.title)}</h2>
      ${alt.length ? `<p class="muted">${escapeHtml(alt.join(' · '))}</p>` : ''}
      <p class="muted">${escapeHtml(meta || '—')}</p>
      <div class="chips">
        ${(detail.genres || []).map((genre) => `<button type="button" class="chip chip-link" data-genre="${escapeHtml(genre)}" title="Ver animes de ${escapeHtml(genre)}">${escapeHtml(genre)}</button>`).join('')}
      </div>
      <p class="anime-desc">${escapeHtml(detail.synopsis || '')}</p>
      <div class="anime-actions">
        <button id="fav-btn" type="button" class="ghost fav-toggle${favorite ? ' active' : ''}" aria-pressed="${favorite}">${favorite ? '♥ Nos favoritos' : '♡ Favoritar'}</button>
        ${resume ? `<button id="resume-btn" type="button" class="primary">${escapeHtml(resumeLabel)}</button>` : ''}
      </div>
    </div>`;

  wireAnimeActions(detail);

  const seasons = seasonsOf(detail);
  if (state.season === null || !seasons.some((season) => season.number === state.season)) {
    state.season = seasons.length ? seasons[0].number : 1;
  }

  if (state.pendingPlay) {
    const wanted = state.pendingPlay;
    const match = (detail.episodes || []).find((ep) => ep.id === wanted.id)
      || (detail.episodes || []).find((ep) => ep.season === wanted.season && ep.number === wanted.number);
    state.pendingPlay = null;
    if (match) {
      state.season = match.season ?? 1;
      renderEpisodes();
      playEpisode(match);
      return;
    }
  }

  renderEpisodes();
}

function renderEpisodes() {
  const detail = state.anime;
  if (!detail) return;

  const seasons = seasonsOf(detail);
  const season = state.season;
  const eps = (detail.episodes || [])
    .filter((ep) => (ep.season ?? 1) === season)
    .sort((a, b) => a.number - b.number);

  els.seasonTabs.innerHTML = '';
  for (const entry of seasons) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `season-tab${entry.number === season ? ' active' : ''}`;
    button.textContent = `T${entry.number}`;
    button.addEventListener('click', () => {
      state.season = entry.number;
      renderEpisodes();
    });
    els.seasonTabs.appendChild(button);
  }

  els.episodeMeta.textContent = `Temporada ${season} · ${eps.length} episódio(s)`;
  els.episodeStatus.textContent = '';
  els.episodes.innerHTML = '';

  if (!eps.length) {
    els.episodes.innerHTML = '<p class="status">Nenhum episódio nesta temporada.</p>';
    return;
  }

  const progress = lib ? lib.getProgress(detail.id) : null;

  for (const ep of eps) {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'ep-card';

    let watched = 0;
    if (progress && progress.episodeId === ep.id && progress.currentTime > 0) {
      watched = lib.progressPercent(progress);
    }

    card.innerHTML = `
      <span class="ep-thumb" style="background-image:url('${escapeHtml(ep.still || detail.cover || '')}')">
        <span class="ep-play">▶</span>
        ${watched > 0 ? `<span class="progress-bar"><span style="width:${watched}%"></span></span>` : ''}
      </span>
      <span class="ep-body">
        <span class="ep-label">Ep. ${ep.number}${watched > 0 ? ` · ${watched}%` : ''}</span>
        ${ep.title ? `<span class="ep-title">${escapeHtml(ep.title)}</span>` : ''}
      </span>`;
    card.addEventListener('click', () => playEpisode(ep));
    els.episodes.appendChild(card);
  }
}

async function openEpisodeFromCard(item) {
  try {
    const res = await fetch(apiUrl(`/api/episode/${encodeURIComponent(item.id)}`));
    const data = await res.json();
    if (!res.ok || !data?.anime?.id) throw new Error(data.error || 'episódio indisponível');
    await openAnime(data.anime.id, 'home', { episode: item });
  } catch (err) {
    els.homeStatus.textContent = `Não foi possível abrir o episódio: ${err.message}`;
  }
}

/* ---------- player HLS ---------- */

function currentProgressEntry() {
  const play = state.currentPlay;
  if (!play || !play.episode) return null;
  const ep = play.episode;
  const anime = ep.anime || {};
  const animeId = anime.id || state.anime?.id || '';
  if (!animeId) return null;

  const duration = Number.isFinite(els.video.duration) ? els.video.duration : 0;
  return {
    animeId,
    animeTitle: anime.title || state.anime?.title || '',
    cover: anime.cover || state.anime?.cover || '',
    episodeId: ep.id,
    season: ep.season ?? 1,
    number: ep.number ?? 0,
    episodeTitle: ep.title || '',
    audio: play.audio,
    currentTime: Number(els.video.currentTime) || 0,
    duration,
  };
}

function persistProgress({ force = false } = {}) {
  if (!lib || !state.currentPlay) return;
  if (els.video.ended) return;
  if (!force && Date.now() - state.lastSaveAt < 4000) return;

  const entry = currentProgressEntry();
  if (!entry) return;
  if (entry.duration > 0 && entry.currentTime >= entry.duration - 2) return;
  if (entry.currentTime <= 0 && !force) return;

  state.lastSaveAt = Date.now();
  lib.saveProgress(entry);
}

function resumeSecondsFor(data) {
  if (!lib) return 0;
  const animeId = data.anime?.id || state.anime?.id || '';
  const rec = lib.getProgress(animeId);
  if (!rec || rec.episodeId !== data.id) return 0;
  return lib.resumeTime(rec);
}

function applyResume(seconds) {
  if (!seconds) return;
  const seek = () => {
    try {
      els.video.currentTime = seconds;
    } catch {
      /* seek indisponível */
    }
  };
  if (els.video.readyState >= 1) seek();
  else els.video.addEventListener('loadedmetadata', seek, { once: true });

  const label = `Retomando de ${lib.formatClock(seconds)}`;
  els.playerStatus.textContent = label;
  setTimeout(() => {
    if (els.playerStatus.textContent === label) els.playerStatus.textContent = '';
  }, 5000);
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

function setBuffer(label) {
  els.buffer.classList.remove('hidden');
  els.bufferFill.style.width = '100%';
  els.bufferLabel.textContent = label || 'Carregando…';
}

function hideBuffer() {
  els.buffer.classList.add('hidden');
  els.bufferFill.style.width = '0%';
}

function playEpisode(ep) {
  persistProgress({ force: true });
  els.player.classList.remove('hidden');
  document.body.classList.add('locked');
  els.playerTitle.textContent = `EP ${ep.number} · ${ep.title || 'Episódio'}`;
  els.playerMeta.textContent = [state.anime?.title || '', ep.audio].filter(Boolean).join(' · ');
  els.playerStatus.textContent = '';
  els.files.innerHTML = '';
  destroyHls();
  state.currentPlay = null;
  els.video.pause();
  els.video.removeAttribute('src');
  els.video.load();
  setBuffer('Carregando stream…');

  startAfPlay(ep);
}

async function startAfPlay(ep) {
  persistProgress({ force: true });
  destroyHls();
  hideBuffer();
  els.files.innerHTML = '';
  els.player.classList.remove('hidden');
  document.body.classList.add('locked');
  els.playerTitle.textContent = `EP ${ep.number} · ${ep.title || 'Episódio'}`;
  els.playerMeta.textContent = [state.anime?.title || '', ep.audio].filter(Boolean).join(' · ');
  els.playerStatus.textContent = '';
  state.currentPlay = null;
  els.video.pause();
  els.video.removeAttribute('src');
  els.video.load();
  setBuffer('Carregando stream…');

  try {
    const res = await fetch(apiUrl(`/api/episode/${encodeURIComponent(ep.id)}`));
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'falha ao abrir o episódio');

    const online = (data.streams || []).filter((stream) => stream.src && !stream.offline);
    if (!online.length) {
      hideBuffer();
      els.playerStatus.textContent = 'Sem stream disponível para este episódio.';
      return;
    }

    const saved = lib
      ? lib.getAllProgress().find((rec) => rec.episodeId === data.id)?.audio || ''
      : '';
    const preferred = online.find((stream) => stream.audio === saved)
      || online.find((stream) => stream.audio === state.audioPref)
      || online.find((stream) => stream.audio === 'dublado')
      || online[0];
    startStream(data, preferred.audio);
  } catch (err) {
    hideBuffer();
    els.playerStatus.textContent = err.message;
  }
}

function startStream(data, audio) {
  const online = (data.streams || []).filter((stream) => stream.src && !stream.offline);
  const stream = online.find((entry) => entry.audio === audio) || online[0];
  if (!stream) return;

  persistProgress({ force: true });
  state.currentPlay = null;
  destroyHls();
  hideBuffer();
  els.video.pause();
  els.video.removeAttribute('src');
  els.video.load();
  setBuffer('Carregando stream…');

  state.currentPlay = { kind: 'hls', episode: data, audio: stream.audio };
  els.playerTitle.textContent = `EP ${data.number} · ${data.title || 'Episódio'}`;
  els.playerMeta.textContent = [
    state.anime?.title || data.anime?.title || '',
    stream.audio,
  ].filter(Boolean).join(' · ');
  els.playerStatus.textContent = '';

  els.files.innerHTML = '';
  const list = document.createElement('div');
  list.className = 'file-list';

  for (const entry of online) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = entry.audio;
    if (entry.audio === stream.audio) button.classList.add('active');
    button.addEventListener('click', () => {
      state.audioPref = entry.audio;
      saveAudioPref(entry.audio);
      startStream(data, entry.audio);
    });
    list.appendChild(button);
  }

  if (data.nextEpisode) {
    const next = document.createElement('button');
    next.type = 'button';
    next.className = 'next-ep';
    next.textContent = `Próximo: EP ${data.nextEpisode.number} →`;
    next.addEventListener('click', () => startAfPlay(data.nextEpisode));
    list.appendChild(next);
  }

  const qualityLabel = document.createElement('label');
  qualityLabel.className = 'af-quality';
  qualityLabel.innerHTML = 'Qualidade <select id="af-quality"><option value="-1">Auto</option></select>';
  els.files.append(list, qualityLabel);
  const qualitySelect = qualityLabel.querySelector('select');
  qualitySelect.addEventListener('change', () => {
    if (state.hls) state.hls.currentLevel = Number(qualitySelect.value);
  });

  const src = apiUrl(stream.src);

  if (window.Hls && window.Hls.isSupported()) {
    const hls = new window.Hls({ maxBufferLength: 30 });
    state.hls = hls;
    hls.loadSource(src);
    hls.attachMedia(els.video);

    hls.on(window.Hls.Events.MANIFEST_PARSED, () => {
      const levels = hls.levels || [];
      qualitySelect.innerHTML = '<option value="-1">Auto</option>' + levels
        .map((level, index) => {
          const label = level.height ? `${level.height}p` : `${Math.round(level.bitrate / 1000)}k`;
          return `<option value="${index}">${label}</option>`;
        })
        .join('');
      applyResume(resumeSecondsFor(data));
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
      hideBuffer();
      els.playerStatus.textContent = `Erro no stream (${info.details || 'desconhecido'})`;
    });
    return;
  }

  if (els.video.canPlayType('application/vnd.apple.mpegurl')) {
    els.video.src = src;
    applyResume(resumeSecondsFor(data));
    els.video.play().catch(() => {});
    return;
  }

  hideBuffer();
  els.playerStatus.textContent = 'HLS não suportado neste navegador.';
}

function closePlayer() {
  persistProgress({ force: true });
  destroyHls();
  state.currentPlay = null;
  hideBuffer();
  els.video.pause();
  els.video.removeAttribute('src');
  els.video.load();
  els.player.classList.add('hidden');
  document.body.classList.remove('locked');
  renderLibraryRows();
  if (state.anime && !els.animeView.classList.contains('hidden')) renderAnime();
}

/* ---------- comentários ---------- */

const COMMENT_NAME_KEY = 'anime-desk-comment-name';

function readCommentName() {
  try {
    return localStorage.getItem(COMMENT_NAME_KEY) || '';
  } catch {
    return '';
  }
}

function saveCommentName(name) {
  try {
    localStorage.setItem(COMMENT_NAME_KEY, name);
  } catch {
    /* storage indisponível */
  }
}

function formatCommentTime(ms) {
  try {
    return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(ms));
  } catch {
    return '';
  }
}

function renderComments() {
  if (!els.commentsList) return;
  const list = state.comments || [];

  if (els.commentsCount) {
    els.commentsCount.textContent = list.length
      ? `${list.length} comentário${list.length === 1 ? '' : 's'}`
      : '';
  }

  if (!list.length) {
    els.commentsList.innerHTML = '<p class="status">Nenhum comentário ainda. Seja o primeiro.</p>';
    return;
  }

  els.commentsList.innerHTML = list.map((comment) => `
    <article class="comment">
      <header>
        <strong>${escapeHtml(comment.name)}</strong>
        <time datetime="${escapeHtml(new Date(comment.at).toISOString())}">${escapeHtml(formatCommentTime(comment.at))}</time>
      </header>
      <p>${escapeHtml(comment.text)}</p>
    </article>`).join('');
}

async function loadComments(animeId) {
  state.comments = [];
  state.commentsAnimeId = animeId;

  if (els.commentsStatus) els.commentsStatus.textContent = '';
  if (els.commentsCount) els.commentsCount.textContent = '';
  if (els.commentsList) els.commentsList.innerHTML = '<p class="status">Carregando comentários…</p>';

  try {
    const res = await fetch(apiUrl(`/api/comments/${encodeURIComponent(animeId)}`));
    const data = await res.json().catch(() => ({}));
    if (state.commentsAnimeId !== animeId) return;
    if (!res.ok) throw new Error(data.error || 'falha ao carregar comentários');
    state.comments = Array.isArray(data.comments) ? data.comments : [];
    renderComments();
  } catch (err) {
    if (state.commentsAnimeId !== animeId) return;
    if (els.commentsList) {
      els.commentsList.innerHTML = `<p class="status">Não foi possível carregar os comentários: ${escapeHtml(err.message)}</p>`;
    }
  }
}

async function submitComment() {
  const animeId = state.commentsAnimeId;
  if (!animeId) return;

  const name = els.commentName.value.trim();
  const text = els.commentText.value.trim();

  if (!name) {
    els.commentsStatus.textContent = 'Informe seu nome.';
    els.commentName.focus();
    return;
  }
  if (text.length < 3) {
    els.commentsStatus.textContent = 'Escreva um comentário.';
    els.commentText.focus();
    return;
  }

  els.commentSubmit.disabled = true;
  els.commentsStatus.textContent = 'Enviando…';

  try {
    const res = await fetch(apiUrl(`/api/comments/${encodeURIComponent(animeId)}`), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, text }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'falha ao enviar o comentário');

    if (state.commentsAnimeId === animeId) {
      state.comments = [data.comment, ...(state.comments || []).filter((c) => c.id !== data.comment.id)];
      renderComments();
      els.commentText.value = '';
      saveCommentName(name);
      els.commentsStatus.textContent = 'Comentário publicado.';
      setTimeout(() => {
        if (els.commentsStatus.textContent === 'Comentário publicado.') els.commentsStatus.textContent = '';
      }, 3500);
    }
  } catch (err) {
    els.commentsStatus.textContent = err.message;
  } finally {
    els.commentSubmit.disabled = false;
  }
}

/* ---------- mangás (Nexus) ---------- */

const MANGA_STATUS_LABEL = {
  RELEASING: 'em lançamento',
  COMPLETED: 'completo',
  HIATUS: 'em hiato',
  CANCELLED: 'cancelado',
};

const MANGA_TYPE_LABEL = {
  MANGA: 'Mangá',
  MANHWA: 'Manhwa',
  MANHUA: 'Manhua',
  WEBTOON: 'Webtoon',
  NOVEL: 'Novel',
};

function mangaStatusLabel(status) {
  return MANGA_STATUS_LABEL[status] || status || '';
}

function mangaTypeLabel(type) {
  return MANGA_TYPE_LABEL[type] || type || '';
}

/* ---------- NSFW (liga/desliga, ativo por padrão; esconde obras 18+ do Nexus) ---------- */

const EYE_OFF_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/><line x1="2" x2="22" y1="2" y2="22"/></svg>';
const EYE_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>';

function syncNsfwButton() {
  if (!els.nsfwBtn) return;
  const on = state.nsfwEnabled;
  // Ativo (padrão) = conteúdo adulto oculto -> olho riscado.
  // Desativado = conteúdo adulto visível -> olho aberto.
  els.nsfwBtn.innerHTML = on ? EYE_OFF_ICON : EYE_ICON;
  els.nsfwBtn.classList.toggle('active', on);
  els.nsfwBtn.classList.toggle('revealing', !on);
  els.nsfwBtn.setAttribute('aria-pressed', String(on));
  const label = on
    ? 'NSFW ativo: conteúdo adulto oculto. Clique para mostrar.'
    : 'NSFW desativado: conteúdo adulto visível. Clique para ocultar.';
  els.nsfwBtn.setAttribute('aria-label', label);
  els.nsfwBtn.title = label;
}

function applyNsfwChange() {
  if (state.nsfwEnabled && state.chapter && state.mangaWork?.nsfw) closeReader();
  if (state.mangaWork && !els.mangaWorkView.classList.contains('hidden')) renderMangaWork();
  if (!els.mangaView.classList.contains('hidden')) {
    state.manga.page = 1;
    renderMangaContinue();
    loadManga();
  }
  if (!els.listView.classList.contains('hidden')) renderListView();
  if (!els.authView.classList.contains('hidden')) renderAuth();
}

function setNsfw(enabled) {
  const on = Boolean(enabled);
  if (state.nsfwEnabled === on) {
    syncNsfwButton();
    return;
  }
  state.nsfwEnabled = on;
  saveNsfwPref(on);
  syncNsfwButton();
  applyNsfwChange();
}

function fillMangaGenres(genres) {
  if (Array.isArray(genres)) state.mangaGenres = genres;
  const current = els.mangaGenre.value;
  els.mangaGenre.innerHTML = '<option value="">Todos os gêneros</option>' + state.mangaGenres
    .map((genre) => `<option value="${escapeHtml(genre)}">${escapeHtml(genre)}</option>`)
    .join('');
  if ([...els.mangaGenre.options].some((option) => option.value === current)) {
    els.mangaGenre.value = current;
  }
}

function mangaFavoriteButton(item) {
  const button = document.createElement('button');
  button.type = 'button';
  const sync = (on) => {
    button.className = `fav-btn${on ? ' active' : ''}`;
    button.setAttribute('aria-pressed', String(on));
    button.setAttribute('aria-label', on ? 'Remover dos favoritos' : 'Adicionar aos favoritos');
    button.textContent = on ? '♥' : '♡';
  };
  sync(lib.isMangaFavorite(item.id));

  button.addEventListener('click', (event) => {
    event.stopPropagation();
    const on = lib.toggleMangaFavorite({
      id: item.id,
      slug: item.slug,
      title: item.title,
      cover: item.cover,
      year: item.year,
      status: item.status,
      type: item.type,
      nsfw: Boolean(item.nsfw),
    });
    sync(on);
  });
  return button;
}

function mangaCard(item, from = 'manga') {
  const slot = document.createElement('div');
  slot.className = 'poster-slot';

  const card = document.createElement('button');
  card.type = 'button';
  card.className = 'poster';

  const sub = [
    item.year,
    mangaStatusLabel(item.status),
    mangaTypeLabel(item.type),
    item.chaptersCount ? `${item.chaptersCount} cap.` : '',
  ].filter(Boolean).join(' · ');

  card.innerHTML = `
    <div class="poster-img" style="background-image:url('${escapeHtml(item.cover || '')}')">
      ${item.chaptersCount ? `<span class="poster-score">${escapeHtml(item.chaptersCount)} CAP</span>` : ''}
      ${item.nsfw ? '<span class="nsfw-badge" title="Conteúdo adulto (18+)">18+</span>' : ''}
      <span class="poster-play" aria-hidden="true">▶</span>
    </div>
    <span class="poster-title">${escapeHtml(item.title)}</span>
    <span class="poster-sub">${escapeHtml(sub)}</span>`;

  card.addEventListener('click', () => openMangaWork(item.slug || item.id, from));
  slot.appendChild(card);

  if (lib) slot.appendChild(mangaFavoriteButton(item));
  return slot;
}

function renderMangaContinue() {
  if (!els.mangaContinue || !els.mangaContinueRow) return;
  const all = lib ? lib.getAllMangaProgress() : [];
  const progress = all.filter((rec) => !state.nsfwEnabled || !rec.nsfw);
  els.mangaContinue.classList.toggle('hidden', !progress.length);
  els.mangaContinueRow.innerHTML = '';
  if (!progress.length) return;

  els.mangaContinueCount.textContent = `${progress.length} obra${progress.length === 1 ? '' : 's'}`;
  for (const rec of progress) {
    const slot = document.createElement('div');
    slot.className = 'poster-slot';

    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'poster continue-card';
    const pageLabel = rec.page > 0 ? ` · pág. ${rec.page + 1}` : '';
    const label = `Cap. ${rec.number}${rec.chapterLabel ? ` · ${rec.chapterLabel}` : ''}${pageLabel}`;
    card.innerHTML = `
      <div class="poster-img" style="background-image:url('${escapeHtml(rec.cover || '')}')">
        ${rec.number ? `<span class="poster-score">CAP ${escapeHtml(rec.number)}</span>` : ''}
        ${rec.nsfw ? '<span class="nsfw-badge" title="Conteúdo adulto (18+)">18+</span>' : ''}
        <span class="poster-play" aria-hidden="true">▶</span>
      </div>
      <span class="poster-title">${escapeHtml(rec.title || 'Mangá')}</span>
      <span class="poster-sub">${escapeHtml(label)}</span>`;
    card.addEventListener('click', () => openMangaWork(rec.slug || rec.workId, 'manga', { chapterId: rec.chapterId }));

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'remove-btn';
    remove.title = 'Remover de continuar lendo';
    remove.setAttribute('aria-label', 'Remover de continuar lendo');
    remove.textContent = '✕';
    remove.addEventListener('click', (event) => {
      event.stopPropagation();
      lib.clearMangaProgress(rec.workId);
      renderMangaContinue();
    });

    slot.append(card, remove);
    els.mangaContinueRow.appendChild(slot);
  }
}

function openManga({ q = '', genre = '', type = '', status = '', sort = 'recent', page = 1, host = state.manga.host || 'nexus' } = {}) {
  state.mangaScrollY = 0;
  state.manga.host = MANGA_HOSTS.includes(host) ? host : 'nexus';
  state.manga.q = q;
  state.manga.genre = genre;
  state.manga.type = type;
  state.manga.status = status;
  state.manga.sort = sort;
  state.manga.page = page;
  els.mangaQ.value = q;
  if (els.mangaHost) els.mangaHost.value = state.manga.host;
  fillMangaGenres();
  els.mangaGenre.value = genre;
  els.mangaType.value = type;
  els.mangaStatus.value = status;
  els.mangaSort.value = sort;
  showView('manga');
  renderMangaContinue();
  loadManga();
}

async function loadManga() {
  const m = state.manga;
  els.mangaStatusText.textContent = 'Carregando mangás…';
  els.mangaGrid.innerHTML = '';
  els.mangaPager.innerHTML = '';

  const params = new URLSearchParams({
    page: String(m.page),
    sort: m.sort,
    host: m.host || 'nexus',
    // Na API, `nsfw=0` oculta o conteúdo adulto; é o modo com o sistema ativo.
    nsfw: state.nsfwEnabled ? '0' : '1',
  });
  if (m.q) params.set('q', m.q);
  if (m.genre) params.set('genre', m.genre);
  if (m.type) params.set('type', m.type);
  if (m.status) params.set('status', m.status);

  try {
    const res = await fetch(apiUrl(`/api/manga?${params}`));
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'falha ao carregar mangás');

    m.page = data.page || 1;
    m.pages = data.pages || 1;
    m.total = data.total || 0;
    m.loaded = true;
    if (data.host && MANGA_HOSTS.includes(data.host)) m.host = data.host;
    if (els.mangaHost) els.mangaHost.value = m.host || 'nexus';
    fillMangaGenres(data.genres || []);
    els.mangaGenre.value = m.genre;

    els.mangaStatusText.textContent = data.total
      ? `${data.total} mangá(s) · página ${m.page} de ${m.pages}`
      : 'Nada encontrado.';

    for (const item of data.results || []) els.mangaGrid.appendChild(mangaCard(item, 'manga'));
    renderMangaPager();
  } catch (err) {
    els.mangaStatusText.textContent = `Erro: ${err.message}`;
  }
}

function renderMangaPager() {
  const m = state.manga;
  if (!m.pages || m.pages <= 1) return;
  els.mangaPager.innerHTML = '';

  const prev = document.createElement('button');
  prev.type = 'button';
  prev.className = 'ghost';
  prev.textContent = '← Anterior';
  prev.disabled = m.page <= 1;
  prev.addEventListener('click', () => {
    m.page -= 1;
    loadManga();
  });

  const label = document.createElement('span');
  label.className = 'muted';
  label.textContent = `${m.page} / ${m.pages}`;

  const next = document.createElement('button');
  next.type = 'button';
  next.className = 'ghost';
  next.textContent = 'Próxima →';
  next.disabled = m.page >= m.pages;
  next.addEventListener('click', () => {
    m.page += 1;
    loadManga();
  });

  els.mangaPager.append(prev, label, next);
}

async function openMangaWork(ref, from = 'manga', opts = {}) {
  state.mangaReturn = from;
  state.mangaWork = null;
  state.pendingChapter = opts.chapterId || null;
  // guarda onde a lista de mangás estava para voltar exatamente ali depois
  if (!els.mangaView.classList.contains('hidden')) {
    state.mangaScrollY = Math.max(0, window.scrollY || document.documentElement.scrollTop || 0);
  }

  showView('manga-work');
  els.mangaWorkHead.classList.add('hidden');
  els.mangaWorkHead.innerHTML = '';
  els.mangaChapters.innerHTML = '';
  els.mangaChaptersMeta.textContent = '';
  els.mangaWorkStatus.textContent = 'Carregando…';

  try {
    const res = await fetch(apiUrl(`/api/manga/work/${encodeURIComponent(ref)}`));
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'falha ao carregar o mangá');
    state.mangaWork = data;
    renderMangaWork();
  } catch (err) {
    els.mangaWorkStatus.textContent = `Erro: ${err.message}`;
  }
}

function renderMangaWork() {
  const w = state.mangaWork;
  if (!w) return;

  if (w.nsfw && state.nsfwEnabled) {
    els.mangaWorkHead.classList.remove('hidden');
    els.mangaWorkHead.classList.add('nsfw-blocked');
    els.mangaWorkHead.innerHTML = `
      <div class="nsfw-block">
        <span class="nsfw-chip">18+ NSFW</span>
        <h2>${escapeHtml(w.title)}</h2>
        <p class="muted">Conteúdo adulto. O sistema NSFW está ativo, então esta obra e os capítulos ficam ocultos.</p>
        <button id="manga-enable-nsfw" type="button" class="primary">Desativar NSFW e ver</button>
      </div>`;
    $('#manga-enable-nsfw')?.addEventListener('click', () => setNsfw(false));
    els.mangaChapters.innerHTML = '';
    els.mangaChaptersMeta.textContent = '';
    els.mangaWorkStatus.textContent = '';
    return;
  }

  const meta = [
    mangaTypeLabel(w.type),
    w.year,
    mangaStatusLabel(w.status),
    w.demographic ? w.demographic.charAt(0) + w.demographic.slice(1).toLowerCase() : '',
    (w.chapters || []).length ? `${w.chapters.length} cap.` : '',
    w.rating ? `${Number(w.rating).toFixed(1)} ★` : '',
  ].filter(Boolean).join(' · ');

  const favorite = Boolean(lib && lib.isMangaFavorite(w.id));
  const progress = lib ? lib.getMangaProgress(w.id) : null;
  const chapters = w.chapters || [];
  const first = chapters[0] || null;
  const progressChapter = progress
    ? (chapters.find((chapter) => chapter.id === progress.chapterId) || null)
    : null;
  const resumeId = progress ? ((progressChapter && progressChapter.id) || progress.chapterId) : '';
  const resumeNumber = progressChapter ? progressChapter.number : (progress ? progress.number : 0);

  const credits = [
    w.author ? `Roteiro: ${w.author}` : '',
    w.artist && w.artist !== w.author ? `Arte: ${w.artist}` : '',
  ].filter(Boolean).join(' · ');

  els.mangaWorkHead.classList.remove('hidden', 'nsfw-blocked');
  els.mangaWorkHead.innerHTML = `
    <div class="anime-backdrop" style="background-image:url('${escapeHtml(w.cover || '')}')"></div>
    <div class="anime-cover" style="background-image:url('${escapeHtml(w.cover || '')}')"></div>
    <div class="anime-info">
      <h2>${escapeHtml(w.title)}</h2>
      ${w.altTitle ? `<p class="muted">${escapeHtml(w.altTitle)}</p>` : ''}
      <p class="muted">${escapeHtml(meta || '—')}</p>
      <div class="chips">
        ${w.nsfw ? '<span class="nsfw-chip" title="Conteúdo adulto (18+)">18+ NSFW</span>' : ''}
        ${(w.genres || []).map((genre) => `<button type="button" class="chip chip-link" data-manga-genre="${escapeHtml(genre)}" title="Ver mangás de ${escapeHtml(genre)}">${escapeHtml(genre)}</button>`).join('')}
      </div>
      ${credits ? `<p class="muted">${escapeHtml(credits)}</p>` : ''}
      <p class="anime-desc manga-desc">${escapeHtml(w.description || '')}</p>
      <div class="anime-actions">
        <button id="manga-fav-btn" type="button" class="ghost fav-toggle${favorite ? ' active' : ''}" aria-pressed="${favorite}">${favorite ? '♥ Nos favoritos' : '♡ Favoritar'}</button>
        ${resumeId ? `<button id="manga-resume-btn" type="button" class="primary">Continuar cap. ${escapeHtml(resumeNumber)}</button>` : (first ? `<button id="manga-start-btn" type="button" class="primary">Ler cap. ${escapeHtml(first.number)}</button>` : '')}
      </div>
    </div>`;

  els.mangaWorkHead.querySelectorAll('.chip-link').forEach((chip) => {
    chip.addEventListener('click', () => openManga({ genre: chip.dataset.mangaGenre || '', host: w.host || state.manga.host }));
  });

  const favBtn = $('#manga-fav-btn');
  favBtn?.addEventListener('click', () => {
    if (!lib) return;
    const on = lib.toggleMangaFavorite({
      id: w.id,
      slug: w.slug,
      title: w.title,
      cover: w.cover,
      year: w.year,
      status: w.status,
      type: w.type,
      nsfw: Boolean(w.nsfw),
    });
    favBtn.classList.toggle('active', on);
    favBtn.setAttribute('aria-pressed', String(on));
    favBtn.textContent = on ? '♥ Nos favoritos' : '♡ Favoritar';
  });

  if (resumeId) {
    $('#manga-resume-btn')?.addEventListener('click', () => openReader(resumeId));
  } else if (first) {
    $('#manga-start-btn')?.addEventListener('click', () => openReader(first.id));
  }

  renderMangaChapters();
}

function formatShortDate(value) {
  try {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short' }).format(date);
  } catch {
    return '';
  }
}

function renderMangaChapters() {
  const w = state.mangaWork;
  if (!w) return;
  const chapters = w.chapters || [];

  els.mangaChaptersMeta.textContent = chapters.length
    ? `${chapters.length} capítulo${chapters.length === 1 ? '' : 's'}`
    : '';
  els.mangaChapters.innerHTML = '';

  if (!chapters.length) {
    els.mangaWorkStatus.textContent = 'Nenhum capítulo publicado ainda.';
    return;
  }

  els.mangaWorkStatus.textContent = '';
  const progress = lib ? lib.getMangaProgress(w.id) : null;

  for (const chapter of chapters) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `manga-chapter${progress && progress.chapterId === chapter.id ? ' current' : ''}`;
    const label = chapter.label ? `Cap. ${chapter.number} · ${chapter.label}` : `Cap. ${chapter.number}`;
    const sub = chapter.title
      ? chapter.title
      : (chapter.publishedAt ? formatShortDate(chapter.publishedAt) : '—');
    button.innerHTML = `
      <span class="manga-chapter-number">${escapeHtml(label)}</span>
      <span class="manga-chapter-title">${escapeHtml(sub)}</span>`;
    button.addEventListener('click', () => openReader(chapter.id));
    els.mangaChapters.appendChild(button);
  }

  if (state.pendingChapter) {
    const wanted = state.pendingChapter;
    state.pendingChapter = null;
    if (chapters.some((chapter) => chapter.id === wanted)) openReader(wanted);
  }
}

/* ---------- leitor de mangá ---------- */

const readerSaveTimer = { id: null };

function clampUnit(value) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0;
}

function readerPageTop(img) {
  const body = els.readerBody;
  return img.getBoundingClientRect().top - body.getBoundingClientRect().top + body.scrollTop;
}

/** Posição exata no capítulo: índice da página + fração dentro dela (e fração total). */
function currentReaderPosition() {
  const body = els.readerBody;
  const data = state.chapter;
  if (!body || !data) return null;

  const maxScroll = Math.max(1, body.scrollHeight - body.clientHeight);
  const scrollTop = Math.max(0, body.scrollTop);
  const scrollRatio = clampUnit(scrollTop / maxScroll);
  if (data.chapter?.isNovel) return { page: 0, pageRatio: 0, scrollRatio };

  const pages = [...body.querySelectorAll('img.reader-page')];
  if (!pages.length) return { page: 0, pageRatio: 0, scrollRatio };

  let index = 0;
  for (let i = 0; i < pages.length; i += 1) {
    const img = pages[i];
    if (img.offsetHeight <= 0) continue; // página com erro fica display:none
    if (readerPageTop(img) <= scrollTop + 4) index = i;
    else break;
  }
  const target = pages[index];
  const height = Math.max(1, target.offsetHeight || 0);
  const pageRatio = clampUnit((scrollTop - readerPageTop(target)) / height);
  return { page: index, pageRatio, scrollRatio };
}

function clearReaderSaveTimer() {
  if (readerSaveTimer.id) {
    clearTimeout(readerSaveTimer.id);
    readerSaveTimer.id = null;
  }
}

/** Grava a posição atual no registro de "Continuar lendo" (mesmo registro da obra). */
function saveReaderPositionNow() {
  clearReaderSaveTimer();
  if (!lib || state.readerRestoring) return;
  const data = state.chapter;
  if (!data?.chapter?.id) return;
  const work = state.mangaWork || {};
  const source = data.work || {};
  const workId = work.id || source.id;
  if (!workId) return;
  const pos = currentReaderPosition();
  if (!pos) return;

  lib.saveMangaProgress({
    workId,
    slug: work.slug || source.slug || '',
    title: work.title || source.title || '',
    cover: work.cover || source.cover || '',
    chapterId: data.chapter.id,
    number: data.chapter.number,
    chapterLabel: data.chapter.label,
    nsfw: Boolean(work.nsfw || source.nsfw),
    page: pos.page,
    pageRatio: pos.pageRatio,
    scrollRatio: pos.scrollRatio,
  });
}

function scheduleReaderSave() {
  if (state.readerRestoring || !state.chapter) return;
  clearReaderSaveTimer();
  readerSaveTimer.id = setTimeout(() => {
    readerSaveTimer.id = null;
    saveReaderPositionNow();
    syncReaderPageButtons();
  }, 300);
}

/** Reposiciona o leitor na página/fração salva, esperando o layout das imagens até ela. */
async function restoreReaderPosition(saved) {
  const body = els.readerBody;
  const data = state.chapter;
  if (!body || !data || !saved) return;

  if (data.chapter?.isNovel) {
    await new Promise((resolve) => requestAnimationFrame(() => resolve()));
    body.scrollTop = Math.round(clampUnit(saved.scrollRatio) * Math.max(0, body.scrollHeight - body.clientHeight));
    return;
  }

  const pages = [...body.querySelectorAll('img.reader-page')];
  if (!pages.length) return;
  const target = Math.min(pages.length - 1, Math.max(0, Math.trunc(Number(saved.page) || 0)));

  await Promise.all(pages.slice(0, target + 1).map((img) => {
    if (img.complete) return Promise.resolve();
    return new Promise((resolve) => {
      img.addEventListener('load', resolve, { once: true });
      img.addEventListener('error', resolve, { once: true });
      setTimeout(resolve, 8000);
    });
  }));
  await new Promise((resolve) => requestAnimationFrame(() => resolve()));

  const el = pages[target];
  if (!el || el.offsetHeight <= 0) return;
  body.scrollTop = Math.round(readerPageTop(el) + clampUnit(saved.pageRatio) * el.offsetHeight);
}

function readerPages() {
  return [...els.readerBody.querySelectorAll('img.reader-page')];
}

/** Habilita/desabilita as setas de página conforme a posição no capítulo. */
function syncReaderPageButtons() {
  if (!els.readerPrev || !els.readerNext) return;
  const data = state.chapter;
  if (!data) {
    els.readerPrev.disabled = true;
    els.readerNext.disabled = true;
    return;
  }
  const body = els.readerBody;
  const maxScroll = Math.max(0, body.scrollHeight - body.clientHeight);
  const scrollTop = Math.max(0, body.scrollTop);

  if (data.chapter?.isNovel) {
    els.readerPrev.disabled = scrollTop <= 2;
    els.readerNext.disabled = scrollTop >= maxScroll - 2;
    return;
  }

  const pages = readerPages();
  if (!pages.length) {
    els.readerPrev.disabled = true;
    els.readerNext.disabled = true;
    return;
  }
  const pos = currentReaderPosition();
  const index = pos ? pos.page : 0;
  els.readerPrev.disabled = index <= 0 && scrollTop <= 4;
  els.readerNext.disabled = index >= pages.length - 1;
}

/** Avança/volta uma página (imagem) ou uma tela no caso de novel. */
async function gotoReaderPage(delta) {
  const data = state.chapter;
  if (!data) return;
  const body = els.readerBody;

  if (data.chapter?.isNovel) {
    const step = Math.max(120, Math.round(body.clientHeight * 0.88));
    body.scrollBy({ top: delta * step, behavior: 'smooth' });
    setTimeout(syncReaderPageButtons, 380);
    return;
  }

  const pages = readerPages();
  if (!pages.length) return;
  const pos = currentReaderPosition();
  const base = pos ? pos.page : 0;
  const target = Math.min(pages.length - 1, Math.max(0, base + delta));

  if (target === base) {
    // já no limite: encosta no topo ou no fim
    body.scrollTo({ top: delta < 0 ? 0 : body.scrollHeight, behavior: 'smooth' });
    setTimeout(syncReaderPageButtons, 380);
    return;
  }

  const img = pages[target];
  if (img && img.offsetHeight <= 0) {
    img.loading = 'eager';
    await new Promise((resolve) => {
      if (img.complete) return resolve();
      img.addEventListener('load', resolve, { once: true });
      img.addEventListener('error', resolve, { once: true });
      setTimeout(resolve, 4000);
    });
    if (state.chapter !== data) return;
  }
  if (!img || img.offsetHeight <= 0) return;

  body.scrollTo({ top: Math.max(0, Math.round(readerPageTop(img))), behavior: 'smooth' });
  setTimeout(syncReaderPageButtons, 380);
}

function closeReader() {
  if (!els.reader || els.reader.classList.contains('hidden')) return;
  saveReaderPositionNow();
  clearReaderSaveTimer();
  state.readerRestoring = false;
  els.reader.classList.add('hidden');
  els.readerBody.innerHTML = '';
  document.body.classList.remove('locked');
  state.chapter = null;
  if (state.mangaWork && !els.mangaWorkView.classList.contains('hidden')) renderMangaWork();
  renderMangaContinue();
}

async function openReader(chapterId) {
  if (!chapterId) return;
  if (state.nsfwEnabled && state.mangaWork?.nsfw) return;
  const token = (state.readerToken || 0) + 1;
  state.readerToken = token;
  clearReaderSaveTimer();
  state.readerRestoring = true;

  els.reader.classList.remove('hidden');
  document.body.classList.add('locked');
  els.readerBody.scrollTop = 0;
  els.readerBody.innerHTML = '<p class="status">Carregando capítulo…</p>';
  els.readerStatus.textContent = '';
  state.chapter = null;

  try {
    const res = await fetch(apiUrl(`/api/manga/chapter/${encodeURIComponent(chapterId)}`));
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'falha ao abrir o capítulo');
    if (state.readerToken !== token) return; // outro capítulo abriu no meio

    state.chapter = data;
    els.readerBody.innerHTML = '';
    els.readerBody.scrollTop = 0;

    // Mesmo capítulo do registro salvo: retoma da página/fração exata.
    const saved = lib && data.work?.id ? lib.getMangaProgress(data.work.id) : null;
    const sameChapter = Boolean(saved && saved.chapterId === data.chapter.id);
    const hasPosition = Boolean(saved && (saved.page > 0 || saved.pageRatio > 0 || saved.scrollRatio > 0));
    const resume = sameChapter && hasPosition ? saved : null;

    if (data.chapter.isNovel) {
      const text = document.createElement('div');
      text.className = 'reader-text';
      const paragraphs = String(data.chapter.content || '').split(/\n{2,}/).filter((block) => block.trim());
      if (paragraphs.length) text.innerHTML = paragraphs.map((block) => `<p>${escapeHtml(block)}</p>`).join('');
      else text.innerHTML = '<p class="status">Capítulo sem texto disponível.</p>';
      els.readerBody.appendChild(text);
    } else {
      const pages = data.chapter.pages || [];
      if (!pages.length) {
        els.readerBody.innerHTML = '<p class="status">Nenhuma página disponível para este capítulo.</p>';
      }
      pages.forEach((page, index) => {
        const img = document.createElement('img');
        img.className = 'reader-page';
        img.src = page;
        img.alt = `Página ${index + 1}`;
        img.decoding = 'async';
        // Ao retomar mais adiante, as páginas até a salva carregam já para o
        // layout (offsetTop) ficar certo antes de rolar até lá.
        img.loading = (resume && index <= resume.page) || index < 3 ? 'eager' : 'lazy';
        img.referrerPolicy = 'no-referrer';
        img.addEventListener('error', () => {
          img.style.display = 'none';
        });
        els.readerBody.appendChild(img);
      });
    }

    if (data.chapter.authorNote) {
      const note = document.createElement('p');
      note.className = 'reader-note';
      note.textContent = `Nota do autor: ${data.chapter.authorNote}`;
      els.readerBody.appendChild(note);
    }

    if (lib && data.work?.id && data.chapter?.id) {
      lib.saveMangaProgress({
        workId: data.work.id,
        slug: data.work.slug,
        title: data.work.title,
        cover: data.work.cover,
        chapterId: data.chapter.id,
        number: data.chapter.number,
        chapterLabel: data.chapter.label,
        nsfw: Boolean(state.mangaWork?.nsfw || data.work?.nsfw),
        page: resume ? resume.page : 0,
        pageRatio: resume ? resume.pageRatio : 0,
        scrollRatio: resume ? resume.scrollRatio : 0,
      });
      els.mangaContinue.classList.remove('hidden');
    }

    if (resume) {
      els.readerStatus.textContent = 'Voltando para onde você parou…';
      await restoreReaderPosition(resume);
      if (state.readerToken !== token) return;
      els.readerStatus.textContent = '';
    }
    syncReaderPageButtons();
  } catch (err) {
    if (state.readerToken === token) {
      els.readerBody.innerHTML = `<p class="status">${escapeHtml(err.message || 'capítulo indisponível')}</p>`;
    }
  } finally {
    if (state.readerToken === token) {
      state.readerRestoring = false;
      syncReaderPageButtons();
    }
  }
}

/* ---------- perfil (nome + senha) ---------- */

const AUTH_STORAGE_KEY = 'anime-desk-account';
const DISCORD_URL = String(window.ANIME_DESK_DISCORD || '').trim();

function readSavedAccount() {
  try {
    const raw = JSON.parse(localStorage.getItem(AUTH_STORAGE_KEY) || 'null');
    if (raw && typeof raw.token === 'string' && raw.token) {
      const profile = raw.profile && typeof raw.profile.name === 'string' ? raw.profile : null;
      return { token: raw.token, profile };
    }
  } catch {
    /* storage indisponível */
  }
  return { token: '', profile: null };
}

function saveAccount() {
  try {
    if (state.auth.token) {
      localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify({ token: state.auth.token, profile: state.auth.profile }));
    } else {
      localStorage.removeItem(AUTH_STORAGE_KEY);
    }
  } catch {
    /* storage indisponível */
  }
}

function authHeader() {
  return state.auth.token ? { Authorization: `Bearer ${state.auth.token}` } : {};
}

function syncAuthButton() {
  const name = state.auth.token ? (state.auth.profile?.name || '') : '';
  els.authBtn.textContent = name || 'Entrar';
  els.authBtn.title = name ? `Perfil de ${name}` : 'Entrar ou criar perfil';
}

function setAuthMode(mode) {
  state.auth.mode = mode === 'register' ? 'register' : 'login';
  const register = state.auth.mode === 'register';
  els.authTabLogin.classList.toggle('active', !register);
  els.authTabRegister.classList.toggle('active', register);
  els.authConfirmField.classList.toggle('hidden', !register);
  els.authSubmit.textContent = register ? 'Criar perfil' : 'Entrar';
  els.authPassword.setAttribute('autocomplete', register ? 'new-password' : 'current-password');
  els.authStatus.textContent = '';
}

function renderAuth() {
  const profile = state.auth.profile;
  const logged = Boolean(state.auth.token && profile);

  els.authGuest.classList.toggle('hidden', logged);
  els.authProfile.classList.toggle('hidden', !logged);

  if (!logged) {
    setAuthMode(state.auth.mode);
    return;
  }

  const name = profile.name || '—';
  els.profileName.textContent = name;
  els.profileAvatar.textContent = (String(name).trim().charAt(0) || '?').toUpperCase();
  els.profileSince.textContent = profile.createdAt
    ? `Perfil criado em ${formatShortDate(profile.createdAt)}`
    : '';

  const stats = [
    ['Favoritos (anime)', lib ? lib.getFavorites().length : 0],
    ['Favoritos (mangá)', lib ? lib.getMangaFavorites().length : 0],
    ['Animes em andamento', lib ? lib.getAllProgress().length : 0],
    ['Mangás em leitura', lib ? lib.getAllMangaProgress().length : 0],
  ];
  els.profileStats.innerHTML = stats.map(([label, value]) => `
    <div class="stat">
      <strong>${escapeHtml(value)}</strong>
      <span>${escapeHtml(label)}</span>
    </div>`).join('');
  els.authProfileStatus.textContent = '';
}

async function refreshAccount() {
  const token = state.auth.token;
  if (!token) return;
  try {
    const res = await fetch(apiUrl('/api/auth/me'), { headers: { Authorization: `Bearer ${token}` } });
    if (state.auth.token !== token) return; // saiu ou trocou de conta enquanto a resposta vinha
    if (res.status === 401) {
      state.auth.token = '';
      state.auth.profile = null;
      saveAccount();
      syncAuthButton();
      if (!els.authView.classList.contains('hidden')) renderAuth();
      return;
    }
    if (!res.ok) return;
    const data = await res.json().catch(() => ({}));
    if (state.auth.token !== token) return;
    if (data.profile && data.profile.name) {
      state.auth.profile = data.profile;
      saveAccount();
      syncAuthButton();
      if (!els.authView.classList.contains('hidden')) renderAuth();
    }
  } catch {
    /* sem rede: mantém o perfil salvo */
  }
}

function openAuth() {
  showView('auth');
  renderAuth();
  if (state.auth.token) refreshAccount();
}

async function submitAuth() {
  if (state.auth.busy) return;
  const mode = state.auth.mode;
  const register = mode === 'register';
  const name = els.authName.value.trim();
  const password = els.authPassword.value;
  const confirm = els.authPassword2.value;

  const fail = (message, focus) => {
    els.authStatus.textContent = message;
    focus?.focus();
  };

  if (!name) return fail('Informe seu nome.', els.authName);
  if (!password) return fail('Informe sua senha.', els.authPassword);
  if (register) {
    if (password.length < 6) return fail('A senha precisa ter pelo menos 6 caracteres.', els.authPassword);
    if (password !== confirm) return fail('As senhas não conferem.', els.authPassword2);
  }

  state.auth.busy = true;
  els.authSubmit.disabled = true;
  els.authStatus.textContent = register ? 'Criando perfil…' : 'Entrando…';

  try {
    const res = await fetch(apiUrl(`/api/auth/${register ? 'register' : 'login'}`), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, password }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'falha ao entrar');

    state.auth.token = data.token || '';
    state.auth.profile = data.profile || null;
    els.authPassword.value = '';
    els.authPassword2.value = '';
    saveAccount();
    syncAuthButton();
    renderAuth();
    els.authProfileStatus.textContent = register
      ? `Perfil criado. Bem-vindo, ${state.auth.profile?.name || name}!`
      : `Bem-vindo de volta, ${state.auth.profile?.name || name}!`;
  } catch (err) {
    els.authStatus.textContent = err.message;
  } finally {
    state.auth.busy = false;
    els.authSubmit.disabled = false;
  }
}

async function logoutAccount() {
  const token = state.auth.token;
  state.auth.token = '';
  state.auth.profile = null;
  saveAccount();
  syncAuthButton();
  renderAuth();
  els.authName.value = '';
  if (!token) return;
  try {
    await fetch(apiUrl('/api/auth/logout'), { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
  } catch {
    /* sessão já caiu no servidor */
  }
}

/* ---------- eventos ---------- */

els.searchForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const query = els.searchInput.value.trim();
  if (!query) return;
  openBrowse({ q: query });
});

els.browseForm.addEventListener('submit', (event) => {
  event.preventDefault();
  state.browse.q = els.browseQ.value.trim();
  state.browse.genre = els.browseGenre.value;
  state.browse.audio = els.browseAudio.value;
  state.browse.page = 1;
  loadBrowse();
});

els.browseGenre.addEventListener('change', () => {
  state.browse.genre = els.browseGenre.value;
  state.browse.page = 1;
  loadBrowse();
});

els.browseAudio.addEventListener('change', () => {
  state.browse.audio = els.browseAudio.value;
  state.browse.page = 1;
  loadBrowse();
});

els.backBtn.addEventListener('click', goHome);

els.animeBack.addEventListener('click', () => {
  if (state.returnTo === 'browse') showView('browse');
  else if (state.returnTo === 'list') showView('list');
  else goHome();
});

els.authBtn.addEventListener('click', openAuth);
els.authBack.addEventListener('click', goHome);
els.authForm.addEventListener('submit', (event) => {
  event.preventDefault();
  submitAuth();
});
els.authTabLogin.addEventListener('click', () => setAuthMode('login'));
els.authTabRegister.addEventListener('click', () => setAuthMode('register'));
els.authListBtn.addEventListener('click', openList);
els.authLogout.addEventListener('click', logoutAccount);

if (DISCORD_URL) {
  els.authForgot.href = DISCORD_URL;
  els.authForgot.title = 'Recuperar senha no Discord do site';
} else {
  els.authForgot.addEventListener('click', (event) => {
    event.preventDefault();
    els.authStatus.textContent = 'Recuperação pelo Discord: o link do Discord do site ainda não foi configurado.';
  });
  els.authHint.textContent = 'Perdeu a senha? Fale com a gente no Discord do site para recuperar o perfil.';
}

els.mangaBtn.addEventListener('click', () => {
  // saindo da ficha de um mangá pelo botão do topo: volta para a lista onde parou
  if (els.mangaWorkView && !els.mangaWorkView.classList.contains('hidden')) {
    els.mangaWorkBack.click();
    return;
  }
  openManga({});
});
els.nsfwBtn?.addEventListener('click', () => setNsfw(!state.nsfwEnabled));
els.mangaBack.addEventListener('click', goHome);
els.mangaWorkBack.addEventListener('click', () => {
  showView('manga', { keepScroll: true });
  renderMangaContinue();
  if (!state.manga.loaded) loadManga();
  const y = state.mangaScrollY || 0;
  requestAnimationFrame(() => {
    window.scrollTo({ top: y, behavior: 'auto' });
  });
});

els.mangaForm.addEventListener('submit', (event) => {
  event.preventDefault();
  state.manga.q = els.mangaQ.value.trim();
  state.manga.genre = els.mangaGenre.value;
  state.manga.type = els.mangaType.value;
  state.manga.status = els.mangaStatus.value;
  state.manga.sort = els.mangaSort.value || 'recent';
  state.manga.page = 1;
  loadManga();
});

els.mangaHost?.addEventListener('change', () => {
  const host = MANGA_HOSTS.includes(els.mangaHost.value) ? els.mangaHost.value : 'nexus';
  state.manga.host = host;
  saveMangaHostPref(host);
  // gêneros/tipos/status são específicos de cada host: começam limpos
  state.manga.genre = '';
  state.manga.type = '';
  state.manga.status = '';
  els.mangaGenre.value = '';
  els.mangaType.value = '';
  els.mangaStatus.value = '';
  state.mangaGenres = [];
  fillMangaGenres();
  state.manga.q = els.mangaQ.value.trim();
  state.manga.sort = els.mangaSort.value || 'recent';
  state.manga.page = 1;
  loadManga();
});

for (const select of [els.mangaGenre, els.mangaType, els.mangaStatus, els.mangaSort]) {
  select.addEventListener('change', () => {
    state.manga.q = els.mangaQ.value.trim();
    state.manga.genre = els.mangaGenre.value;
    state.manga.type = els.mangaType.value;
    state.manga.status = els.mangaStatus.value;
    state.manga.sort = els.mangaSort.value || 'recent';
    state.manga.page = 1;
    loadManga();
  });
}

els.readerClose.addEventListener('click', closeReader);
els.readerPrev.addEventListener('click', () => gotoReaderPage(-1));
els.readerNext.addEventListener('click', () => gotoReaderPage(1));
els.readerBody.addEventListener('scroll', () => {
  if (els.reader && !els.reader.classList.contains('hidden')) scheduleReaderSave();
}, { passive: true });

els.logo.addEventListener('click', goHome);
els.homeBtn.addEventListener('click', goHome);
els.listBtn.addEventListener('click', openList);
els.listBack.addEventListener('click', goHome);
els.closePlayer.addEventListener('click', closePlayer);

els.player.addEventListener('click', (event) => {
  if (event.target === els.player) closePlayer();
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && els.reader && !els.reader.classList.contains('hidden')) {
    closeReader();
    return;
  }

  if (els.reader && !els.reader.classList.contains('hidden')) {
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      const tag = event.target?.tagName;
      if (tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') {
        event.preventDefault();
        gotoReaderPage(event.key === 'ArrowRight' ? 1 : -1);
      }
    }
    return;
  }

  if (event.key === 'Escape' && !els.player.classList.contains('hidden')) {
    closePlayer();
    return;
  }

  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
  if (!els.player.classList.contains('hidden')) return;
  if (els.homeView.classList.contains('hidden')) return;
  const tag = event.target?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

  event.preventDefault();
  stepHero(event.key === 'ArrowRight' ? 1 : -1);
});

els.video.addEventListener('waiting', () => {
  if (state.currentPlay?.kind === 'hls') setBuffer('Carregando…');
});

els.video.addEventListener('playing', hideBuffer);
els.video.addEventListener('canplay', hideBuffer);

els.video.addEventListener('error', () => {
  if (!state.currentPlay || state.currentPlay.kind !== 'hls') return;
  if (state.hls) return; // hls.js trata os erros do HLS
  hideBuffer();
  els.playerStatus.textContent = 'Não foi possível tocar este stream.';
});

els.video.addEventListener('timeupdate', () => {
  persistProgress();
});

els.video.addEventListener('pause', () => {
  persistProgress({ force: true });
});

els.video.addEventListener('ended', () => {
  const play = state.currentPlay;
  if (!play || !play.episode || !lib) return;
  const ep = play.episode;
  const anime = ep.anime || {};
  const animeId = anime.id || state.anime?.id || '';
  if (!animeId) return;

  const next = ep.nextEpisode;
  if (next) {
    lib.saveProgress({
      animeId,
      animeTitle: anime.title || state.anime?.title || '',
      cover: anime.cover || state.anime?.cover || '',
      episodeId: next.id,
      season: next.season ?? ep.season ?? 1,
      number: next.number ?? 0,
      episodeTitle: next.title || '',
      audio: play.audio,
      currentTime: 0,
      duration: 0,
    });
  } else {
    lib.clearProgress(animeId);
  }

  renderLibraryRows();
  if (state.anime?.id === animeId) renderAnime();
});

els.commentsForm.addEventListener('submit', (event) => {
  event.preventDefault();
  submitComment();
});

if (els.commentName && !els.commentName.value) els.commentName.value = readCommentName();

window.addEventListener('pagehide', () => {
  persistProgress({ force: true });
  if (state.chapter) saveReaderPositionNow();
});

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    persistProgress({ force: true });
    if (state.chapter) saveReaderPositionNow();
  }
});

const savedAccount = readSavedAccount();
state.auth.token = savedAccount.token;
state.auth.profile = savedAccount.profile;
syncAuthButton();
syncNsfwButton();
if (state.auth.token) refreshAccount();

loadHome();
