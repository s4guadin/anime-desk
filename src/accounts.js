import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  AUTH_MAX_ATTEMPTS,
  AUTH_WINDOW_MS,
  SESSION_TTL_MS,
  bearerToken,
  buildAccountRecord,
  hashSessionToken,
  makeSessionToken,
  parseAccountRecord,
  publicProfile,
  validateLogin,
  validateRegister,
  verifyPassword,
} from '../shared/accounts.js';

/**
 * Contas locais (Node): um JSON em `data/accounts.json` com
 *   { accounts: { [nomeEmMinusculas]: registro }, sessions: { [sha256(token)]: { key, createdAt, expiresAt } } }
 * Escritas serializadas; arquivo ausente/corrompido vira store vazio.
 * No site publicado (GitHub Pages) as contas ficam no KV do Worker.
 */
export function createAccountStore(filePath) {
  let cache = null;
  let chain = Promise.resolve();
  const attempts = new Map();

  function serialize(task) {
    const next = chain.then(task, task);
    chain = next.catch(() => {});
    return next;
  }

  function pruneSessions(store) {
    const now = Date.now();
    for (const [hash, session] of Object.entries(store.sessions)) {
      if (!session || typeof session !== 'object' || !session.expiresAt || session.expiresAt <= now) {
        delete store.sessions[hash];
      }
    }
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
    if (!cache.accounts || typeof cache.accounts !== 'object' || Array.isArray(cache.accounts)) cache.accounts = {};
    if (!cache.sessions || typeof cache.sessions !== 'object' || Array.isArray(cache.sessions)) cache.sessions = {};
    pruneSessions(cache);
    return cache;
  }

  async function save() {
    await mkdir(path.dirname(filePath), { recursive: true });
    await writeFile(filePath, JSON.stringify(cache ?? {}, null, 2), 'utf8');
  }

  async function openSession(store, key) {
    pruneSessions(store);
    const token = makeSessionToken();
    const tokenHash = await hashSessionToken(token);
    store.sessions[tokenHash] = {
      key,
      createdAt: Date.now(),
      expiresAt: Date.now() + SESSION_TTL_MS,
    };
    return token;
  }

  async function sessionAccount(store, authorization) {
    const token = bearerToken(authorization);
    if (!token) return null;
    const tokenHash = await hashSessionToken(token);
    const session = store.sessions[tokenHash];
    if (!session || !session.expiresAt || session.expiresAt <= Date.now()) return null;
    const record = parseAccountRecord(store.accounts[session.key]);
    if (!record) return null;
    return { tokenHash, record };
  }

  function register(body) {
    return serialize(async () => {
      const check = validateRegister(body);
      if (!check.ok) return check;

      const store = await load();
      if (parseAccountRecord(store.accounts[check.key])) {
        return { ok: false, status: 409, error: 'esse nome já está em uso' };
      }

      const record = await buildAccountRecord({ name: check.name, key: check.key, password: check.password });
      store.accounts[check.key] = record;
      const token = await openSession(store, check.key);
      await save();
      return { ok: true, status: 201, token, profile: publicProfile(record) };
    });
  }

  function login(body, ip) {
    return serialize(async () => {
      const check = validateLogin(body);
      if (!check.ok) return check;

      const now = Date.now();
      const key = String(ip || 'anon');
      let rate = attempts.get(key);
      if (!rate || now - rate.since > AUTH_WINDOW_MS) rate = { since: now, count: 0 };
      if (rate.count >= AUTH_MAX_ATTEMPTS) {
        return { ok: false, status: 429, error: 'muitas tentativas; tente de novo em instantes' };
      }
      rate.count += 1;
      attempts.set(key, rate);

      const store = await load();
      const record = parseAccountRecord(store.accounts[check.key]);
      if (!record || !(await verifyPassword(check.password, record))) {
        return { ok: false, status: 401, error: 'nome ou senha inválidos' };
      }

      const token = await openSession(store, check.key);
      await save();
      return { ok: true, status: 200, token, profile: publicProfile(record) };
    });
  }

  function me(authorization) {
    return serialize(async () => {
      const store = await load();
      const found = await sessionAccount(store, authorization);
      if (!found) return { ok: false, status: 401, error: 'sessão inválida' };
      return { ok: true, status: 200, profile: publicProfile(found.record) };
    });
  }

  function logout(authorization) {
    return serialize(async () => {
      const store = await load();
      const token = bearerToken(authorization);
      if (token) {
        const tokenHash = await hashSessionToken(token);
        if (store.sessions[tokenHash]) {
          delete store.sessions[tokenHash];
          await save();
        }
      }
      return { ok: true, status: 200 };
    });
  }

  return { register, login, me, logout };
}
