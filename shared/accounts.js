/**
 * Regras de conta (perfil com nome e senha), usadas pelo servidor Node
 * (`src/accounts.js`) e pelo Cloudflare Worker (`worker/worker.js`).
 *
 * - Nome: 3–20 caracteres, letras (com acento), números, espaço, `_ . -`;
 *   a chave da conta é o nome normalizado em minúsculas.
 * - Senha: 6–100 caracteres; guardada só como hash PBKDF2-SHA256 (100.000
 *   iterações, sal de 16 bytes). A senha nunca é armazenada nem devolvida.
 * - Sessão: token aleatório de 32 bytes (hex); o servidor guarda só o
 *   SHA-256 do token, com validade de 30 dias.
 *
 * WebCrypto (`crypto.subtle`) funciona igual no Node 20+ e no Workers.
 */

export const ACCOUNT_NAME_MIN = 3;
export const ACCOUNT_NAME_MAX = 20;
export const PASSWORD_MIN = 6;
export const PASSWORD_MAX = 100;
export const PBKDF2_ITERATIONS = 100_000;
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const AUTH_WINDOW_MS = 60 * 1000;
export const AUTH_MAX_ATTEMPTS = 20;

const NAME_PATTERN = /^[\p{L}\p{N} _.\-]+$/u;

const encoder = new TextEncoder();

function bytesToHex(bytes) {
  let out = '';
  for (const byte of bytes) out += byte.toString(16).padStart(2, '0');
  return out;
}

function hexToBytes(hex) {
  const clean = String(hex || '');
  if (clean.length % 2 !== 0 || !/^[0-9a-f]*$/i.test(clean)) return new Uint8Array(0);
  const bytes = new Uint8Array(clean.length / 2);
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

/** Comparação de strings em tempo constante (sobre hex de mesmo tamanho). */
export function timingSafeEqual(a, b) {
  const left = String(a || '');
  const right = String(b || '');
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i += 1) {
    diff |= left.charCodeAt(i) ^ right.charCodeAt(i);
  }
  return diff === 0;
}

/* ---------- nome e senha (regras) ---------- */

export function cleanAccountName(value) {
  return String(value ?? '')
    .split('')
    .map((ch) => (ch < ' ' || ch === '\u007F' ? ' ' : ch))
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
}

export function accountKey(name) {
  return cleanAccountName(name).toLowerCase();
}

export function validateAccountName(value) {
  const name = cleanAccountName(value);
  if (!name) return { ok: false, status: 400, error: 'informe um nome' };
  if (name.length < ACCOUNT_NAME_MIN) {
    return { ok: false, status: 400, error: `o nome precisa ter ${ACCOUNT_NAME_MIN} a ${ACCOUNT_NAME_MAX} caracteres` };
  }
  if (name.length > ACCOUNT_NAME_MAX) {
    return { ok: false, status: 400, error: `o nome precisa ter ${ACCOUNT_NAME_MIN} a ${ACCOUNT_NAME_MAX} caracteres` };
  }
  if (!NAME_PATTERN.test(name)) {
    return { ok: false, status: 400, error: 'use letras, números, espaço, ponto, hífen ou _ no nome' };
  }
  return { ok: true, name, key: name.toLowerCase() };
}

export function validateAccountPassword(value) {
  const password = typeof value === 'string' ? value : '';
  if (password.length < PASSWORD_MIN) {
    return { ok: false, status: 400, error: `a senha precisa ter ${PASSWORD_MIN} a ${PASSWORD_MAX} caracteres` };
  }
  if (password.length > PASSWORD_MAX) {
    return { ok: false, status: 400, error: `a senha precisa ter ${PASSWORD_MIN} a ${PASSWORD_MAX} caracteres` };
  }
  if (!password.trim()) return { ok: false, status: 400, error: 'a senha não pode ser só espaços' };
  return { ok: true, password };
}

/** Valida o corpo do cadastro: `{ name, password }`. */
export function validateRegister(body) {
  if (!body || typeof body !== 'object') return { ok: false, status: 400, error: 'dados inválidos' };
  const name = validateAccountName(body.name);
  if (!name.ok) return name;
  const password = validateAccountPassword(body.password);
  if (!password.ok) return password;
  return { ok: true, name: name.name, key: name.key, password: password.password };
}

/** Valida o corpo do login: nome e senha preenchidos (regras completas só no cadastro). */
export function validateLogin(body) {
  if (!body || typeof body !== 'object') return { ok: false, status: 400, error: 'dados inválidos' };
  const name = cleanAccountName(body.name);
  if (!name) return { ok: false, status: 400, error: 'informe seu nome' };
  if (name.length > ACCOUNT_NAME_MAX) return { ok: false, status: 400, error: 'nome inválido' };
  const password = typeof body.password === 'string' ? body.password : '';
  if (!password || password.length > PASSWORD_MAX) {
    return { ok: false, status: 400, error: 'informe sua senha' };
  }
  return { ok: true, name, key: name.toLowerCase(), password };
}

/* ---------- hash, token ---------- */

export function randomHex(byteLength = 16) {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

/** PBKDF2-SHA256 (deriva 256 bits). Devolve `{ salt, hash, iterations }`. */
export async function hashPassword(password, saltHex = randomHex(16), iterations = PBKDF2_ITERATIONS) {
  const material = await crypto.subtle.importKey(
    'raw',
    encoder.encode(String(password ?? '')),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: hexToBytes(saltHex), iterations, hash: 'SHA-256' },
    material,
    256,
  );
  return { salt: saltHex, hash: bytesToHex(new Uint8Array(bits)), iterations };
}

export async function verifyPassword(password, record) {
  if (!record || typeof record !== 'object' || !record.salt || !record.hash) return false;
  const iterations = Number(record.iterations) || PBKDF2_ITERATIONS;
  const derived = await hashPassword(password, record.salt, iterations);
  return timingSafeEqual(derived.hash, record.hash);
}

export function makeSessionToken() {
  return randomHex(32);
}

export async function hashSessionToken(token) {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(String(token || '')));
  return bytesToHex(new Uint8Array(digest));
}

/** `Authorization: Bearer <token>` -> token (ou ''). */
export function bearerToken(header) {
  const match = /^Bearer\s+([0-9a-f]{32,128})$/i.exec(String(header || '').trim());
  return match ? match[1] : '';
}

export function parseAccountRecord(raw) {
  if (!raw) return null;
  let record;
  try {
    record = typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch {
    return null;
  }
  if (!record || typeof record !== 'object') return null;
  if (!record.name || !record.key || !record.salt || !record.hash) return null;
  return record;
}

/** Perfil público de uma conta (nunca inclui sal ou hash). */
export function publicProfile(record) {
  const clean = parseAccountRecord(record);
  if (!clean) return null;
  return { name: clean.name, createdAt: clean.createdAt || null };
}

/** Monta o registro completo da conta a partir de nome + senha. */
export async function buildAccountRecord({ name, key, password }) {
  const hashed = await hashPassword(password);
  return {
    name,
    key,
    salt: hashed.salt,
    hash: hashed.hash,
    iterations: hashed.iterations,
    createdAt: new Date().toISOString(),
  };
}
