import { spawn } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { ffmpegPath } from './ffmpeg.js';

const DIR = path.join(process.cwd(), 'data', 'remux');
const MAX_JOBS = 1;
const MAX_FILES = Number(process.env.REMUX_MAX_FILES || 8);
const MAX_BYTES = Number(process.env.REMUX_MAX_BYTES || 2 * 1024 ** 3);

/** key -> { state, percent, error, etaSeconds, startedAt, ... } */
const jobs = new Map();
const queue = [];
let active = 0;

fs.mkdirSync(DIR, { recursive: true });

// Restos de uma execução interrompida não servem para nada.
for (const name of fs.readdirSync(DIR)) {
  if (name.endsWith('.part')) {
    try {
      fs.unlinkSync(path.join(DIR, name));
    } catch {
      /* ignora */
    }
  }
}

function validHash(hash) {
  return typeof hash === 'string' && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i.test(hash);
}

export function pathFor(hash, idx) {
  if (!validHash(hash)) return null;
  if (!Number.isInteger(idx) || idx < 0) return null;
  return path.join(DIR, `${hash.toLowerCase()}-${idx}.mp4`);
}

function fileSize(file) {
  try {
    const stat = fs.statSync(file);
    return stat.size;
  } catch {
    return 0;
  }
}

export function status(hash, idx) {
  const file = pathFor(hash, idx);
  if (!file) return { state: 'error', percent: 0, error: 'parâmetros inválidos' };

  const size = fileSize(file);
  if (size > 0) return { state: 'done', percent: 100, size };

  const job = jobs.get(`${hash.toLowerCase()}:${idx}`);
  if (!job) return { state: 'idle', percent: 0 };

  return {
    state: job.state,
    percent: Math.round(job.percent || 0),
    etaSeconds: job.etaSeconds ?? null,
    error: job.error || null,
  };
}

/** Enfileira o remux se ainda não existir cache nem job em andamento. */
export function ensure(hash, idx, source) {
  const file = pathFor(hash, idx);
  if (!file) return { state: 'error', percent: 0, error: 'parâmetros inválidos' };

  if (fileSize(file) > 0) return status(hash, idx);

  const key = `${hash.toLowerCase()}:${idx}`;
  const current = jobs.get(key);
  if (current && (current.state === 'running' || current.state === 'queued')) {
    return status(hash, idx);
  }

  const job = {
    key,
    file,
    source,
    state: 'queued',
    percent: 0,
    startedAt: 0,
    error: null,
  };
  jobs.set(key, job);
  queue.push(job);
  pump();
  return status(hash, idx);
}

function pump() {
  while (active < MAX_JOBS && queue.length) {
    const job = queue.shift();
    if (fileSize(job.file) > 0) {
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
    '-map', '0:v:0',
    '-map', '0:a:0?',
    '-c:v', 'copy',
    '-c:a', 'aac',
    '-b:a', '192k',
    '-movflags', '+faststart',
    '-f', 'mp4',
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

    // out_time_us está em microssegundos; out_time_ms também (nome herdado).
    const seconds = Number((micro || millis)[1]) / 1_000_000;
    const percent = Math.min(99, (seconds / duration) * 100);
    job.percent = percent;

    if (percent > 2) {
      const elapsed = (Date.now() - job.startedAt) / 1000;
      job.etaSeconds = Math.max(1, Math.round((elapsed / percent) * (100 - percent)));
    }
  });

  ff.on('error', (err) => {
    finish(async () => {
      job.state = 'error';
      job.error = err.code === 'ENOENT' ? 'ffmpeg não encontrado no servidor' : err.message;
      await cleanup(temp);
      console.error('[remux] falha no ffmpeg:', job.error);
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
          job.error = `falha ao salvar o mp4: ${err.message}`;
        }
      } else {
        job.state = 'error';
        job.error = `ffmpeg saiu com código ${code}`;
        const tail = stderr.trim().split('\n').slice(-2).join(' ').trim();
        if (tail) job.error += `: ${tail.slice(0, 220)}`;
        await cleanup(temp);
        console.error('[remux]', job.error);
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

/** Mantém o cache limitado em quantidade e tamanho. */
function prune() {
  let entries;
  try {
    entries = fs.readdirSync(DIR)
      .filter((name) => name.endsWith('.mp4'))
      .map((name) => {
        const file = path.join(DIR, name);
        const stat = fs.statSync(file);
        return { file, size: stat.size, at: stat.mtimeMs };
      })
      .sort((a, b) => b.at - a.at);
  } catch {
    return;
  }

  let total = 0;
  entries.forEach((entry, index) => {
    total += entry.size;
    if (index < MAX_FILES && total <= MAX_BYTES) return;
    try {
      fs.unlinkSync(entry.file);
    } catch {
      /* ignora */
    }
  });
}
