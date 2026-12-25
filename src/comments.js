import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  COMMENTS_PER_ANIME,
  COMMENT_INTERVAL_MS,
  makeCommentId,
  normalizeComment,
  parseCommentList,
  validateComment,
} from '../shared/comments.js';

/**
 * Armazenamento local dos comentários (Node): um JSON por arquivo em
 * `data/comments.json`, `{ [animeId]: [comentario, ...] }`, mais recente
 * primeiro. Escritas serializadas; leitura ausente/corrompida vira `{}`.
 * No ar (GitHub Pages) os comentários ficam no KV do Worker.
 */
export function createCommentStore(filePath) {
  let cache = null;
  let chain = Promise.resolve();
  const lastPostByIp = new Map();

  function serialize(task) {
    const next = chain.then(task, task);
    chain = next.catch(() => {});
    return next;
  }

  async function load() {
    if (cache) return cache;
    try {
      const raw = await readFile(filePath, 'utf8');
      const parsed = JSON.parse(raw);
      cache = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
      cache = {};
    }
    return cache;
  }

  async function save() {
    await mkdir(path.dirname(filePath), { recursive: true });
    await writeFile(filePath, JSON.stringify(cache ?? {}, null, 2), 'utf8');
  }

  function list(animeId) {
    return serialize(async () => {
      const store = await load();
      return parseCommentList(store[animeId] || []);
    });
  }

  function add(animeId, body, ip) {
    return serialize(async () => {
      const result = validateComment(body);
      if (!result.ok) return result;

      const key = String(ip || 'anon');
      const now = Date.now();
      const last = lastPostByIp.get(key) || 0;
      const wait = COMMENT_INTERVAL_MS - (now - last);
      if (wait > 0) {
        return {
          ok: false,
          status: 429,
          error: `aguarde ${Math.ceil(wait / 1000)}s para comentar de novo`,
        };
      }
      lastPostByIp.set(key, now);

      const store = await load();
      const current = parseCommentList(store[animeId] || []);
      const comment = normalizeComment({
        id: makeCommentId(),
        name: result.name,
        text: result.text,
        at: now,
      });
      const next = [comment, ...current].slice(0, COMMENTS_PER_ANIME);
      store[animeId] = next;
      await save();
      return { ok: true, comment, comments: next };
    });
  }

  return { list, add };
}
