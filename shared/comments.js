/**
 * Regras de comentários compartilhadas entre o servidor Node (src/comments.js)
 * e o Cloudflare Worker (worker/worker.js).
 *
 * Comentários são por anime (`animeId`). Aqui vive só o que é puro:
 * validação/limpeza do texto, formato do registro e o hash do IP usado no
 * limite de um comentário a cada 15s.
 */

export const COMMENT_NAME_MAX = 40;
export const COMMENT_TEXT_MIN = 3;
export const COMMENT_TEXT_MAX = 1000;
export const COMMENTS_PER_ANIME = 200;
export const COMMENT_INTERVAL_MS = 15_000;

function stripControl(value, keepNewlines) {
  const text = String(value ?? '');
  const re = keepNewlines
    ? /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g
    : /[\u0000-\u001F\u007F]/g;
  return text.replace(re, '');
}

function cleanName(value) {
  return stripControl(value, false).replace(/\s+/g, ' ').trim();
}

function cleanText(value) {
  return stripControl(value, true)
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Valida o corpo `{ name, text }` de um POST de comentário. */
export function validateComment(input) {
  const name = cleanName(input?.name);
  const text = cleanText(input?.text);

  if (!name) return { ok: false, status: 400, error: 'informe seu nome' };
  if (name.length > COMMENT_NAME_MAX) {
    return { ok: false, status: 400, error: `nome com até ${COMMENT_NAME_MAX} caracteres` };
  }
  if (!text) return { ok: false, status: 400, error: 'escreva um comentário' };
  if (text.length < COMMENT_TEXT_MIN) {
    return { ok: false, status: 400, error: `comentário com pelo menos ${COMMENT_TEXT_MIN} caracteres` };
  }
  if (text.length > COMMENT_TEXT_MAX) {
    return { ok: false, status: 400, error: `comentário com até ${COMMENT_TEXT_MAX} caracteres` };
  }

  return { ok: true, name, text };
}

export function makeCommentId() {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${Date.now().toString(36)}-${rand}`;
}

/** Registro limpo e seguro para ir e voltar do armazenamento. */
export function normalizeComment(record) {
  if (!record || typeof record !== 'object') return null;
  const name = cleanName(record.name);
  const text = cleanText(record.text);
  if (!name || !text) return null;
  return {
    id: String(record.id || makeCommentId()),
    name: name.slice(0, COMMENT_NAME_MAX),
    text: text.slice(0, COMMENT_TEXT_MAX),
    at: Number(record.at) || Date.now(),
  };
}

/** Aceita o valor cru do storage (string JSON, array ou null) e devolve a lista. */
export function parseCommentList(raw) {
  let parsed = raw;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(parsed)) return [];
  return parsed
    .map(normalizeComment)
    .filter(Boolean)
    .slice(0, COMMENTS_PER_ANIME);
}

/** Hash curto do IP para a chave de rate limit (o IP não é guardado). */
export async function hashIp(ip) {
  const data = new TextEncoder().encode(`anime-desk-comments:${String(ip || 'anon')}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(digest)]
    .slice(0, 8)
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}
