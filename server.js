import express from 'express';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { search } from './src/search.js';
import { home as animeHome, animeById } from './src/catalog.js';
import { lookupTitles } from './src/episodes.js';
import { seasonTitles } from './src/tvmaze.js';
import { ffmpegPath } from './src/ffmpeg.js';
import * as remux from './src/remux.js';
import * as subtitles from './src/subtitles.js';
import * as torrents from './src/torrents.js';
import * as animefire from './src/animefire.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const FFMPEG = ffmpegPath();

const app = express();
app.use(express.json({ limit: '64kb' }));
app.use(express.static(path.join(__dirname, 'public'), {
  maxAge: '1h',
  setHeaders: (res, filePath) => {
    if (/\.(?:html|js|css)$/i.test(filePath)) {
      res.setHeader('Cache-Control', 'no-cache');
    }
  },
}));

let ffmpegOk = false;
function probeFfmpeg() {
  return new Promise((resolve) => {
    const proc = spawn(FFMPEG, ['-version'], { stdio: 'ignore' });
    proc.on('error', () => resolve(false));
    proc.on('close', (code) => resolve(code === 0));
  });
}

const MIME = {
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  webm: 'video/webm',
  ogv: 'video/ogg',
  mkv: 'video/x-matroska',
  avi: 'video/x-msvideo',
  mov: 'video/quicktime',
  ts: 'video/mp2t',
};

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, uptime: process.uptime(), ffmpeg: ffmpegOk });
});

app.get('/api/home', async (_req, res) => {
  try {
    res.json(await animeHome());
  } catch (err) {
    res.status(502).json({ error: err.message });
  }
});

app.get('/api/anime/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'id inválido' });
  }
  try {
    const anime = await animeById(id);
    if (!anime) return res.status(404).json({ error: 'anime não encontrado' });
    res.json(anime);
  } catch (err) {
    res.status(502).json({ error: err.message });
  }
});

/**
 * Nomes de episódio que o AniList não tem: consulta o Kitsu pelos números
 * pedidos. `numbers` é numeração absoluta, separada por vírgula (máx. 40).
 */
app.get('/api/episodes/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'id inválido' });
  }

  const numbers = String(req.query.numbers || '')
    .split(',')
    .map((value) => Number(value.trim()))
    .filter((value) => Number.isInteger(value) && value >= 1 && value <= 5000);

  if (!numbers.length) {
    return res.status(400).json({ error: 'parâmetro numbers é obrigatório' });
  }

  try {
    const anime = await animeById(id);
    if (!anime) return res.status(404).json({ error: 'anime não encontrado' });

    const titles = await lookupTitles(
      id,
      [anime.titleRomaji, anime.titleEnglish],
      numbers,
    );
    res.json({ titles });
  } catch (err) {
    res.status(502).json({ error: err.message });
  }
});

/**
 * Nomes por temporada do TVmaze: `{ "2": { "7": "Beyond Tenacity" } }`.
 * Cobre as séries de entrada única no AniList, onde o número do release é da
 * temporada e a fonte numera a série inteira.
 */
app.get('/api/episodes/:id/seasons', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'id inválido' });
  }

  try {
    const anime = await animeById(id);
    if (!anime) return res.status(404).json({ error: 'anime não encontrado' });

    const seasons = await seasonTitles(id, [
      anime.titleRomaji,
      anime.titleEnglish,
      anime.title,
    ]);
    res.json({ seasons });
  } catch (err) {
    res.status(502).json({ error: err.message });
  }
});

app.get('/api/search', async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (!q) return res.status(400).json({ error: 'parâmetro q é obrigatório' });

  try {
    const data = await search(q, {
      page: Math.max(1, Number(req.query.page) || 1),
      pages: Math.min(6, Math.max(1, Number(req.query.pages) || 1)),
      category: String(req.query.c || '1_2'),
    });
    res.json(data);
  } catch (err) {
    res.status(502).json({ error: err.message });
  }
});

app.post('/api/open', async (req, res) => {
  const magnet = String(req.body?.magnet || '');
  if (!magnet.startsWith('magnet:')) {
    return res.status(400).json({ error: 'magnet inválido' });
  }

  try {
    res.json({ infoHash: await torrents.open(magnet) });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.get('/api/status/:hash', (req, res) => {
  res.json(torrents.status(req.params.hash));
});

/** Streaming direto com suporte a Range (mp4 / webm / ogv). */
app.get('/api/stream/:hash/:idx', (req, res) => {
  const entry = torrents.get(req.params.hash);
  if (!entry || !entry.ready) {
    return res.status(425).json({ error: 'torrent ainda não está pronto' });
  }

  const file = entry.torrent.files[Number(req.params.idx)];
  if (!file) return res.status(404).json({ error: 'arquivo não encontrado' });

  const ext = path.extname(file.name).slice(1).toLowerCase();
  const total = file.length;
  let start = 0;
  let end = total - 1;
  let code = 200;

  const range = req.headers.range;
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
    if (!match) {
      res.status(416).setHeader('Content-Range', `bytes */${total}`);
      return res.end();
    }
    if (match[1]) start = Number(match[1]);
    if (match[2]) end = Number(match[2]);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= total) {
      res.status(416).setHeader('Content-Range', `bytes */${total}`);
      return res.end();
    }
    code = 206;
  }

  end = Math.min(end, total - 1);

  res.status(code);
  res.setHeader('Content-Type', MIME[ext] || 'application/octet-stream');
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Length', String(end - start + 1));
  if (code === 206) {
    res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
  }

  const stream = file.createReadStream({ start, end });
  stream.on('error', () => res.destroy());
  req.on('close', () => stream.destroy());
  // Enquanto o vídeo está aberto, o torrent não pode ser coletado por inatividade.
  const keepAlive = setInterval(() => {
    entry.lastAccess = Date.now();
  }, 60_000);
  res.on('close', () => clearInterval(keepAlive));
  stream.pipe(res);
});

/**
 * Remux com cache em disco: a primeira reprodução de um mkv/avi gera um mp4
 * (ffmpeg -c:v copy) em data/remux; as próximas abrem na hora, com Range.
 */
app.post('/api/remux/:hash/:idx/prepare', (req, res) => {
  const { hash } = req.params;
  const idx = Number(req.params.idx);
  const entry = torrents.get(hash);

  if (!entry || !entry.ready) {
    return res.status(425).json({ error: 'torrent ainda não está pronto' });
  }
  if (!entry.torrent.files[idx]) {
    return res.status(404).json({ error: 'arquivo não encontrado' });
  }
  if (!ffmpegOk) {
    return res.status(503).json({ error: 'ffmpeg não encontrado no servidor' });
  }

  const source = `http://127.0.0.1:${PORT}/api/stream/${hash}/${idx}`;
  res.status(202).json(remux.ensure(hash, idx, source));
});

app.get('/api/remux-status/:hash/:idx', (req, res) => {
  res.json(remux.status(req.params.hash, Number(req.params.idx)));
});

app.get('/api/remux/:hash/:idx', (req, res) => {
  const hash = req.params.hash;
  const idx = Number(req.params.idx);
  const file = remux.pathFor(hash, idx);
  if (!file) return res.status(400).json({ error: 'parâmetros inválidos' });

  const state = remux.status(hash, idx);
  if (state.state !== 'done') {
    return res.status(425).json({ error: 'vídeo ainda não foi preparado', ...state });
  }

  res.sendFile(file, {
    headers: { 'Cache-Control': 'public, max-age=86400' },
  });
});

/**
 * Legendas: faixas do container extraídas para WebVTT em data/subs.
 * A lista vem do cabeçalho (barato); a extração lê o arquivo inteiro, então
 * roda sob demanda e fica em cache no disco.
 */
function subTarget(req) {
  const hash = String(req.params.hash || '');
  const idx = Number(req.params.idx);
  const track = req.params.track === undefined ? null : Number(req.params.track);

  if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i.test(hash)) {
    return { error: 'hash inválido' };
  }
  if (!Number.isInteger(idx) || idx < 0) return { error: 'índice inválido' };
  if (track !== null && (!Number.isInteger(track) || track < 0 || track > 31)) {
    return { error: 'faixa inválida' };
  }
  return { hash, idx, track };
}

function sourceFor(hash, idx) {
  return `http://127.0.0.1:${PORT}/api/stream/${hash}/${idx}`;
}

app.get('/api/subs/:hash/:idx', async (req, res) => {
  const target = subTarget(req);
  if (target.error) return res.status(400).json({ error: target.error });

  const { hash, idx } = target;
  const entry = torrents.get(hash);
  if (!entry || !entry.ready) {
    return res.status(425).json({ error: 'torrent ainda não está pronto', tracks: [] });
  }
  if (!entry.torrent.files[idx]) return res.status(404).json({ error: 'arquivo não encontrado' });
  if (!ffmpegOk) {
    return res.status(503).json({ error: 'ffmpeg não encontrado no servidor', tracks: [] });
  }

  try {
    const { tracks } = await subtitles.probe(hash, idx, sourceFor(hash, idx));
    res.json({
      tracks: tracks.map((track) => ({
        ...track,
        label: subtitles.labelFor(track),
        state: subtitles.status(hash, idx, track.track).state,
      })),
    });
  } catch (err) {
    res.status(502).json({ error: err.message, tracks: [] });
  }
});

app.post('/api/subs/:hash/:idx/:track/prepare', (req, res) => {
  const target = subTarget(req);
  if (target.error) return res.status(400).json({ error: target.error });

  const { hash, idx, track } = target;
  const entry = torrents.get(hash);
  if (!entry || !entry.ready) {
    return res.status(425).json({ error: 'torrent ainda não está pronto' });
  }
  if (!entry.torrent.files[idx]) return res.status(404).json({ error: 'arquivo não encontrado' });
  if (!ffmpegOk) {
    return res.status(503).json({ error: 'ffmpeg não encontrado no servidor' });
  }

  res.status(202).json(subtitles.ensure(hash, idx, track, sourceFor(hash, idx)));
});

app.get('/api/subs/:hash/:idx/:track/status', (req, res) => {
  const target = subTarget(req);
  if (target.error) return res.status(400).json({ error: target.error });
  res.json(subtitles.status(target.hash, target.idx, target.track));
});

app.get('/api/subs/:hash/:idx/:track.vtt', (req, res) => {
  const target = subTarget(req);
  if (target.error) return res.status(400).json({ error: target.error });

  const file = subtitles.pathFor(target.hash, target.idx, target.track);
  if (!file) return res.status(400).json({ error: 'parâmetros inválidos' });

  const state = subtitles.status(target.hash, target.idx, target.track);
  if (state.state !== 'done') {
    return res.status(425).json({ error: 'legenda ainda não foi extraída', ...state });
  }

  res.sendFile(file, {
    headers: {
      'Content-Type': 'text/vtt; charset=utf-8',
      'Cache-Control': 'public, max-age=86400',
    },
  });
});

/**
 * AnimeFire como provedor de episódios: busca, ficha, streams e o proxy HLS.
 * O player do navegador pede o master em `/api/animefire/hls/:ep/:audio`; o
 * servidor reescreve as playlists para a variante/segmento continuar no proxy.
 */
app.get('/vendor/hls.min.js', (_req, res) => {
  res.sendFile(path.join(__dirname, 'node_modules', 'hls.js', 'dist', 'hls.min.js'));
});

app.get('/api/animefire/search', async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (!q) return res.status(400).json({ error: 'parâmetro q é obrigatório' });

  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    res.json(await animefire.search(q, { page }));
  } catch (err) {
    res.status(502).json({ error: err.message });
  }
});

app.get('/api/animefire/match', async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (!q) return res.status(400).json({ error: 'parâmetro q é obrigatório' });

  try {
    const data = await animefire.match(q);
    if (!data) return res.status(404).json({ error: 'anime não encontrado no AnimeFire' });
    res.json(data);
  } catch (err) {
    res.status(502).json({ error: err.message });
  }
});

app.get('/api/animefire/anime/:id', async (req, res) => {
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

app.get('/api/animefire/episode/:id', async (req, res) => {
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

app.get('/api/animefire/hls/:episodeId/:audio', async (req, res) => {
  try {
    await animefire.proxyStream(req, res, req.params.episodeId, req.params.audio);
  } catch (err) {
    if (!res.headersSent) res.status(502).json({ error: err.message });
    else res.end();
  }
});

app.use((req, res) => {
  if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'rota inexistente' });
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});
app.listen(PORT, () => {
  console.log(`anime-desk em http://localhost:${PORT}`);
  probeFfmpeg().then((ok) => {
    ffmpegOk = ok;
    console.log(ok ? 'ffmpeg: disponível (remux ativo)' : 'ffmpeg: ausente (mkv/avi sem player)');
  });
});
