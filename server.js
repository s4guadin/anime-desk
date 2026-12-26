import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as animefire from './src/animefire.js';
import * as manga from './src/nexus.js';
import * as mangalivre from './src/mangalivre.js';
import { createCommentStore } from './src/comments.js';
import { createAccountStore } from './src/accounts.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const comments = createCommentStore(path.join(__dirname, 'data', 'comments.json'));
const accounts = createAccountStore(path.join(__dirname, 'data', 'accounts.json'));

const app = express();

app.use(express.json({ limit: '16kb' }));

app.use(express.static(path.join(__dirname, 'public'), {
  maxAge: '1h',
  setHeaders: (res, filePath) => {
    if (/\.(?:html|js|css)$/i.test(filePath)) {
      res.setHeader('Cache-Control', 'no-cache');
    }
  },
}));

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, uptime: process.uptime(), provider: 'animefire' });
});

/** Home: hero + carrosséis + gêneros, tudo do AnimeFire. */
app.get('/api/home', async (_req, res) => {
  try {
    res.json(await animefire.home());
  } catch (err) {
    res.status(502).json({ error: err.message });
  }
});

/** Catálogo, filtro e busca: `q`, `genre`, `audio`, `page`. */
app.get('/api/browse', async (req, res) => {
  try {
    res.json(await animefire.browse({
      q: String(req.query.q || ''),
      genre: String(req.query.genre || ''),
      audio: String(req.query.audio || ''),
      page: Math.max(1, Number(req.query.page) || 1),
    }));
  } catch (err) {
    res.status(502).json({ error: err.message });
  }
});

app.get('/api/anime/:id', async (req, res) => {
  if (!animefire.safeId(req.params.id)) {
    return res.status(400).json({ error: 'id inválido' });
  }

  try {
    const data = await animefire.anime(req.params.id);
    if (!data) return res.status(404).json({ error: 'anime não encontrado' });
    res.json(data);
  } catch (err) {
    res.status(502).json({ error: err.message });
  }
});

app.get('/api/episode/:id', async (req, res) => {
  if (!animefire.safeId(req.params.id)) {
    return res.status(400).json({ error: 'id inválido' });
  }

  try {
    const data = await animefire.episode(req.params.id);
    if (!data) return res.status(404).json({ error: 'episódio não encontrado' });
    res.json(animefire.publicEpisode(data));
  } catch (err) {
    res.status(502).json({ error: err.message });
  }
});

/** Proxy HLS: master do episódio e, com `?u=`, variante/segmento. */
app.get('/api/animefire/hls/:episodeId/:audio', async (req, res) => {
  try {
    await animefire.proxyStream(req, res, req.params.episodeId, req.params.audio);
  } catch (err) {
    if (!res.headersSent) res.status(502).json({ error: err.message });
    else res.end();
  }
});

/** Hosts de mangá: `host` na query (padrão nexus). */
const MANGA_HOSTS = { nexus: manga, mangalivre };
function mangaHost(value) {
  const key = String(value || 'nexus').trim().toLowerCase();
  return Object.hasOwn(MANGA_HOSTS, key) ? key : '';
}

/** Mangás: catálogo com busca/filtros e paginação (host=nexus|mangalivre). */
app.get('/api/manga', async (req, res) => {
  const hostKey = mangaHost(req.query.host);
  if (!hostKey) return res.status(400).json({ error: 'host inválido' });
  try {
    res.json(await MANGA_HOSTS[hostKey].list({
      q: String(req.query.q || ''),
      genre: String(req.query.genre || ''),
      type: String(req.query.type || ''),
      status: String(req.query.status || ''),
      sort: String(req.query.sort || 'recent'),
      page: Math.max(1, Number(req.query.page) || 1),
      nsfw: String(req.query.nsfw ?? '1'),
    }));
  } catch (err) {
    res.status(502).json({ error: err.message });
  }
});

/** Ficha do mangá (slug ou id; `ml:` = Manga Livre) + capítulos. */
app.get('/api/manga/work/:ref', async (req, res) => {
  const ref = req.params.ref;
  const ml = mangalivre.isMlRef(ref);
  const provider = ml ? mangalivre : manga;
  const target = ml ? mangalivre.stripMlPrefix(ref) : ref;
  if (!provider.safeWorkRef(target)) return res.status(400).json({ error: 'slug inválido' });

  try {
    const data = await provider.work(target);
    if (!data) return res.status(404).json({ error: 'mangá não encontrado' });
    res.json(data);
  } catch (err) {
    res.status(502).json({ error: err.message });
  }
});

/** Capítulo (UUID do Nexus ou `ml:<slug>`): páginas, vizinhos e lista da obra. */
app.get('/api/manga/chapter/:id', async (req, res) => {
  const id = req.params.id;
  const ml = mangalivre.isMlRef(id);
  const provider = ml ? mangalivre : manga;
  const target = ml ? mangalivre.stripMlPrefix(id) : id;
  if (!provider.safeChapterId(target)) return res.status(400).json({ error: 'id inválido' });

  try {
    const data = await provider.chapter(target);
    if (!data) return res.status(404).json({ error: 'capítulo não encontrado' });
    if (!data.access.allowed) {
      return res.status(403).json({ error: 'capítulo bloqueado', reason: data.access.reason });
    }
    res.json(data);
  } catch (err) {
    res.status(502).json({ error: err.message });
  }
});

/** Contas: criar perfil (nome + senha), entrar, sessão atual e sair. */
app.post('/api/auth/register', async (req, res) => {
  try {
    const out = await accounts.register(req.body);
    if (!out.ok) return res.status(out.status).json({ error: out.error });
    res.status(201).json({ token: out.token, profile: out.profile });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const out = await accounts.login(req.body, req.ip);
    if (!out.ok) return res.status(out.status).json({ error: out.error });
    res.json({ token: out.token, profile: out.profile });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/auth/me', async (req, res) => {
  try {
    const out = await accounts.me(req.headers.authorization);
    if (!out.ok) return res.status(out.status).json({ error: out.error });
    res.json({ profile: out.profile });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/auth/logout', async (req, res) => {
  try {
    await accounts.logout(req.headers.authorization);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** Comentários por anime: lista (GET) e envio (POST; JSON { name, text }). */
app.get('/api/comments/:id', async (req, res) => {
  if (!animefire.safeId(req.params.id)) {
    return res.status(400).json({ error: 'id inválido' });
  }

  try {
    const list = await comments.list(req.params.id);
    res.json({ comments: list, total: list.length });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/comments/:id', async (req, res) => {
  if (!animefire.safeId(req.params.id)) {
    return res.status(400).json({ error: 'id inválido' });
  }

  try {
    const out = await comments.add(req.params.id, req.body, req.ip);
    if (!out.ok) return res.status(out.status).json({ error: out.error });
    res.status(201).json({ comment: out.comment, total: out.comments.length });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/vendor/hls.min.js', (_req, res) => {
  res.sendFile(path.join(__dirname, 'node_modules', 'hls.js', 'dist', 'hls.min.js'));
});

app.use((req, res) => {
  if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'rota inexistente' });
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Corpo JSON inválido/grande demais vira erro JSON, nunca HTML.
app.use((err, _req, res, _next) => {
  if (res.headersSent) return res.end();
  const status = err?.status && err.status >= 400 && err.status < 500 ? err.status : 500;
  const error = status === 400 ? 'json inválido' : status === 413 ? 'corpo grande demais' : 'erro interno';
  res.status(status).json({ error });
});

app.listen(PORT, () => {
  console.log(`anime-desk em http://localhost:${PORT} (AnimeFire)`);
});
