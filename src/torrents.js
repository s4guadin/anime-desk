import { tmpdir } from 'node:os';
import path from 'node:path';
import parseTorrent from 'parse-torrent';
import WebTorrent from 'webtorrent';

const CACHE_DIR = path.join(tmpdir(), 'anime-desk-cache');
const IDLE_MS = 45 * 60 * 1000;

const client = new WebTorrent({ maxConns: 80 });

client.on('error', (err) => console.error('[webtorrent]', err.message));

const registry = new Map();

/** Adiciona o magnet ao cliente e devolve o infoHash imediatamente. */
export async function open(magnet) {
  const parsed = await parseTorrent(magnet);
  const hash = parsed.infoHash;
  if (!hash) throw new Error('magnet inválido');

  const existing = registry.get(hash);
  if (existing) {
    existing.lastAccess = Date.now();
    return hash;
  }

  const entry = {
    hash,
    torrent: null,
    ready: false,
    error: null,
    lastAccess: Date.now(),
  };
  registry.set(hash, entry);

  const torrent = client.add(
    magnet,
    { path: CACHE_DIR },
    () => {
      entry.ready = true;
      entry.lastAccess = Date.now();
    }
  );

  entry.torrent = torrent;
  torrent.on('error', (err) => {
    entry.error = err.message;
  });
  torrent.on('warning', () => {});

  return hash;
}

/** Estado do torrent + lista de arquivos quando os metadados já chegaram. */
export function status(hash) {
  const entry = registry.get(hash);
  if (!entry) return { state: 'unknown' };

  if (entry.error) return { state: 'error', error: entry.error };
  if (!entry.ready) {
    return {
      state: 'loading',
      progress: entry.torrent ? entry.torrent.progress : 0,
      peers: entry.torrent ? entry.torrent.numPeers : 0,
    };
  }

  entry.lastAccess = Date.now();
  return {
    state: 'ready',
    infoHash: entry.hash,
    name: entry.torrent.name,
    peers: entry.torrent.numPeers,
    progress: entry.torrent.progress,
    files: entry.torrent.files.map((file, idx) => ({
      idx,
      name: file.name,
      length: file.length,
      progress: file.progress,
      ext: path.extname(file.name).slice(1).toLowerCase(),
    })),
  };
}

export function get(hash) {
  const entry = registry.get(hash);
  if (entry) entry.lastAccess = Date.now();
  return entry;
}

/** Libera torrents sem acesso há 45 min. */
setInterval(() => {
  const now = Date.now();
  for (const [hash, entry] of registry) {
    if (now - entry.lastAccess <= IDLE_MS) continue;
    try {
      entry.torrent?.destroy();
    } catch {
      /* já destruído */
    }
    registry.delete(hash);
  }
}, 10 * 60 * 1000).unref();
