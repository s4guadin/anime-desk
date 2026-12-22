import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as animefire from './src/animefire.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);

const app = express();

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

app.get('/vendor/hls.min.js', (_req, res) => {
  res.sendFile(path.join(__dirname, 'node_modules', 'hls.js', 'dist', 'hls.min.js'));
});

app.use((req, res) => {
  if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'rota inexistente' });
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`anime-desk em http://localhost:${PORT} (AnimeFire)`);
});
