import { spawn } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { ffmpegPath } from './ffmpeg.js';

const DIR = path.join(process.cwd(), 'data', 'subs');
const MAX_JOBS = 1;
const MAX_FILES = Number(process.env.SUBS_MAX_FILES || 40);
const PROBE_TTL = 10 * 60 * 1000;
const PROBE_TIMEOUT = 20_000;

// Bitmap: não há conversão para WebVTT, o navegador não recebe imagem queimada.
const BITMAP = new Set([
  'hdmv_pgs_subtitle',
  'dvd_subtitle',
  'dvb_subtitle',
  'xsub',
  'dvb_teletext',
]);

const LANG = {
  eng: 'en', en: 'en', por: 'pt', pob: 'pt', pb: 'pt', pt: 'pt', spa: 'es', es: 'es',
  jpn: 'ja', ja: 'ja', fre: 'fr', fra: 'fr', fr: 'fr', ger: 'de', deu: 'de', de: 'de',
  ita: 'it', it: 'it', rus: 'ru', ru: 'ru', ara: 'ar', ar: 'ar', chi: 'zh', zho: 'zh',
  zh: 'zh', kor: 'ko', ko: 'ko', hin: 'hi', hi: 'hi', tha: 'th', th: 'th', vie: 'vi',
  vi: 'vi', ind: 'id', id: 'id', may: 'ms', ms: 'ms', tur: 'tr', tr: 'tr', pol: 'pl',
  pl: 'pl', ukr: 'uk', uk: 'uk', heb: 'he', he: 'he', swe: 'sv', sv: 'sv', nor: 'no',
  nob: 'no', dan: 'da', da: 'da', fin: 'fi', fi: 'fi', cze: 'cs', ces: 'cs', hun: 'hu',
  hu: 'hu', gre: 'el', ell: 'el', el: 'el', rum: 'ro', ron: 'ro', hrv: 'hr', srp: 'sr',
  bul: 'bg', fil: 'tl', tgl: 'tl', tl: 'tl', cat: 'ca', und: '', mul: '',
};

const LABEL = {
  en: 'Inglês', pt: 'Português', es: 'Espanhol', ja: 'Japonês', fr: 'Francês',
  de: 'Alemão', it: 'Italiano', ru: 'Russo', ar: 'Árabe', zh: 'Chinês',
  ko: 'Coreano', hi: 'Hindi', th: 'Tailandês', vi: 'Vietnamita', id: 'Indonésio',
  ms: 'Malaio', tr: 'Turco', pl: 'Polonês', uk: 'Ucraniano', he: 'Hebraico',
  sv: 'Sueco', no: 'Norueguês', da: 'Dinamarquês', fi: 'Finlandês', cs: 'Tcheco',
  hu: 'Húngaro', el: 'Grego', ro: 'Romeno', hr: 'Croata', sr: 'Sérvio', bg: 'Búlgaro',
  ca: 'Catalão', tl: 'Filipino',
};

fs.mkdirSync(DIR, { recursive: true });

/** key -> { state, percent, etaSeconds, error, startedAt } */
const jobs = new Map();
const queue = [];
let active = 0;

/** hash:idx -> { at, tracks } */
const probes = new Map();

function validHash(hash) {
  return typeof hash === 'string' && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i.test(hash);
}

function validIdx(idx) {
  return Number.isInteger(idx) && idx >= 0;
}

export function pathFor(hash, idx, track) {
  if (!validHash(hash) || !validIdx(idx)) return null;
  if (!Number.isInteger(track) || track < 0) return null;
  return path.join(DIR, `${hash.toLowerCase()}-${idx}-${track}.vtt`);
}

function sizeOf(file) {
  try {
    return fs.statSync(file).size;
  } catch {
    return 0;
  }
}

function normalizeLang(raw) {
  const code = String(raw || '').toLowerCase().split(/[^a-z]/)[0];
  if (!code) return '';
  if (code in LANG) return LANG[code];
  return code.length === 2 ? code : '';
}

export function labelFor(track) {
  const base = LABEL[track.lang] || (track.lang ? track.lang.toUpperCase() : `Faixa ${track.track + 1}`);
  const title = track.title ? ` · ${track.title}` : '';
  const note = track.supported ? '' : ' · imagem (sem conversão)';
  return `${base}${title}${note}`;
}

/** Lê o cabeçalho do arquivo e devolve as faixas de legenda do container. */
function readStreams(source) {
  return new Promise((resolve) => {
    const proc = spawn(
      ffmpegPath(),
      ['-hide_banner', '-nostdin', '-v', 'info', '-rw_timeout', '15000000', '-i', source],
      { stdio: ['ignore', 'ignore', 'pipe'] },
    );

    let stderr = '';
    let done = false;

    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try {
        proc.kill('SIGKILL');
      } catch {
        /* já encerrou */
      }
      resolve(parseStreams(stderr));
    };

    const timer = setTimeout(finish, PROBE_TIMEOUT);
    proc.stderr.on('data', (chunk) => {
      if (stderr.length < 200_000) stderr += chunk.toString();
    });
    proc.on('error', finish);
    proc.on('close', finish);
  });
}

const STREAM_RE =
  /^\s*Stream #0:(\d+)(?:\[[^\]]*\])?(?:\(([^)]*)\))?[^:]*: Subtitle: ([A-Za-z0-9_]+)(.*)$/;

export function parseStreams(text) {
  const tracks = [];
  let current = null;
  let ordinal = 0;

  for (const raw of String(text).split(/\r?\n/)) {
    const match = STREAM_RE.exec(raw);
    if (match) {
      current = {
        track: ordinal,
        stream: Number(match[1]),
        codec: match[3].toLowerCase(),
        lang: normalizeLang(match[2]),
        title: '',
      };
      ordinal += 1;
      tracks.push(current);
      continue;
    }

    if (!current) continue;

    if (/^\s*Stream #/.test(raw)) {
      current = null;
      continue;
    }

    const meta = /^\s{4,}title\s*:\s*(.+)$/i.exec(raw);
    if (meta) {
      current.title = meta[1].trim();
      current = null;
    }
  }

  return tracks.map((track) => ({
    track: track.track,
    stream: track.stream,
    codec: track.codec,
    lang: track.lang,
    title: track.title,
    supported: !BITMAP.has(track.codec),
  }));
}

/**
 * Lista as faixas de legenda de um arquivo do torrent.
 * Só lê o cabeçalho: custa poucos KB, não baixa o episódio.
 */
export async function probe(hash, idx, source) {
  if (!validHash(hash) || !validIdx(idx)) return { tracks: [] };

  const key = `${hash.toLowerCase()}:${idx}`;
  const hit = probes.get(key);
  if (hit && Date.now() - hit.at < PROBE_TTL) return { tracks: hit.tracks };

  const tracks = await readStreams(source);
  probes.set(key, { at: Date.now(), tracks });
  if (probes.size > 200) probes.delete(probes.keys().next().value);
  return { tracks };
}

export function status(hash, idx, track) {
  const file = pathFor(hash, idx, track);
  if (!file) return { state: 'error', percent: 0, error: 'parâmetros inválidos' };

  if (sizeOf(file) > 0) return { state: 'done', percent: 100 };

  const job = jobs.get(`${hash.toLowerCase()}:${idx}:${track}`);
  if (!job) return { state: 'idle', percent: 0 };

  return {
    state: job.state,
    percent: Math.round(job.percent || 0),
    etaSeconds: job.etaSeconds ?? null,
    error: job.error || null,
  };
}

/** Enfileira a extração da faixa para .vtt (um job por faixa, fila de 1). */
export function ensure(hash, idx, track, source) {
  const file = pathFor(hash, idx, track);
  if (!file) return { state: 'error', percent: 0, error: 'parâmetros inválidos' };

  if (sizeOf(file) > 0) return status(hash, idx, track);

  const key = `${hash.toLowerCase()}:${idx}:${track}`;
  const current = jobs.get(key);
  if (current && (current.state === 'running' || current.state === 'queued')) {
    return status(hash, idx, track);
  }

  const job = {
    key,
    file,
    source,
    track,
    state: 'queued',
    percent: 0,
    etaSeconds: null,
    startedAt: 0,
    error: null,
  };
  jobs.set(key, job);
  queue.push(job);
  pump();
  return status(hash, idx, track);
}

function pump() {
  while (active < MAX_JOBS && queue.length) {
    const job = queue.shift();
    if (sizeOf(job.file) > 0) {
      job.state = 'done';
      job.percent = 100;
      continue;
    }
    start(job);
  }
}

function start(job) {
  active += 1;
  job.state = 'running';
  job.startedAt = Date.now();
  job.percent = 0;
  prune();

  const temp = `${job.file}.part`;
  const args = [
    '-hide_banner',
    '-nostdin',
    '-nostats',
    '-v', 'info',
    '-progress', 'pipe:1',
    '-rw_timeout', '30000000',
    '-i', job.source,
    '-map', `0:s:${job.track}`,
    '-c:s', 'webvtt',
    '-f', 'webvtt',
    '-y', temp,
  ];

  const ff = spawn(ffmpegPath(), args, { stdio: ['ignore', 'pipe', 'pipe'] });
  let duration = 0;
  let stderr = '';
  let finished = false;

  const finish = async (handler) => {
    if (finished) return;
    finished = true;
    active -= 1;
    await handler();
    pump();
  };

  ff.stderr.on('data', (chunk) => {
    const text = chunk.toString();
    if (stderr.length < 6000) stderr += text;
    if (!duration) {
      const match = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(text);
      if (match) duration = Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
    }
  });

  ff.stdout.on('data', (chunk) => {
    const text = chunk.toString();
    const micro = /out_time_us=(\d+)/.exec(text);
    const millis = /out_time_ms=(\d+)/.exec(text);
    if (!duration || (!micro && !millis)) return;

    const seconds = Number((micro || millis)[1]) / 1_000_000;
    job.percent = Math.min(99, (seconds / duration) * 100);
    if (job.percent > 2) {
      const elapsed = (Date.now() - job.startedAt) / 1000;
      job.etaSeconds = Math.max(1, Math.round((elapsed / job.percent) * (100 - job.percent)));
    }
  });

  ff.on('error', (err) => {
    finish(async () => {
      job.state = 'error';
      job.error = err.code === 'ENOENT' ? 'ffmpeg não encontrado no servidor' : err.message;
      await cleanup(temp);
      console.error('[legendas] falha no ffmpeg:', job.error);
    });
  });

  ff.on('close', (code) => {
    finish(async () => {
      if (code === 0) {
        try {
          await fsp.rename(temp, job.file);
          job.state = 'done';
          job.percent = 100;
          job.etaSeconds = 0;
        } catch (err) {
          job.state = 'error';
          job.error = `falha ao salvar o .vtt: ${err.message}`;
        }
      } else {
        job.state = 'error';
        job.error = `ffmpeg saiu com código ${code}`;
        const tail = stderr.trim().split('\n').slice(-2).join(' ').trim();
        if (tail) job.error += `: ${tail.slice(0, 220)}`;
        await cleanup(temp);
        console.error('[legendas]', job.error);
      }
    });
  });
}

async function cleanup(file) {
  try {
    await fsp.unlink(file);
  } catch {
    /* já removido */
  }
}

function prune() {
  let entries;
  try {
    entries = fs.readdirSync(DIR)
      .filter((name) => name.endsWith('.vtt'))
      .map((name) => {
        const file = path.join(DIR, name);
        const stat = fs.statSync(file);
        return { file, at: stat.mtimeMs };
      })
      .sort((a, b) => b.at - a.at);
  } catch {
    return;
  }

  entries.forEach((entry, index) => {
    if (index < MAX_FILES) return;
    try {
      fs.unlinkSync(entry.file);
    } catch {
      /* ignora */
    }
  });
}
