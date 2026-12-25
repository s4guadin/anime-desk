import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import worker from '../worker/worker.js';
import { createAccountStore } from '../src/accounts.js';
import {
  AUTH_MAX_ATTEMPTS,
  PASSWORD_MIN,
  accountKey,
  bearerToken,
  buildAccountRecord,
  cleanAccountName,
  hashPassword,
  hashSessionToken,
  makeSessionToken,
  parseAccountRecord,
  publicProfile,
  timingSafeEqual,
  validateAccountName,
  validateAccountPassword,
  validateLogin,
  validateRegister,
  verifyPassword,
} from '../shared/accounts.js';

/* ---------- regras puras ---------- */

test('validateAccountName normaliza e aplica limites e caracteres', () => {
  assert.equal(cleanAccountName('  Ana   Maria  '), 'Ana Maria');
  const ok = validateAccountName('  João_Farias  ');
  assert.equal(ok.ok, true);
  assert.equal(ok.name, 'João_Farias');
  assert.equal(ok.key, 'joão_farias');
  assert.equal(accountKey('ANA'), accountKey('ana'));

  assert.equal(validateAccountName('').ok, false);
  assert.equal(validateAccountName('ab').ok, false);
  assert.equal(validateAccountName('a'.repeat(21)).ok, false);
  assert.equal(validateAccountName('a'.repeat(20)).ok, true);
  assert.equal(validateAccountName('nome<b>').ok, false);
  assert.equal(validateAccountName('com/barra').ok, false);
  assert.equal(validateAccountName('ok.name-1_2').ok, true);
  assert.equal(validateAccountName('A\u0000na').ok, true, 'controle vira espaço e é limpo');
});

test('validateAccountPassword exige 6–100 caracteres e recusa só espaços', () => {
  assert.equal(validateAccountPassword('').ok, false);
  assert.equal(validateAccountPassword('a'.repeat(PASSWORD_MIN - 1)).ok, false);
  assert.equal(validateAccountPassword('a'.repeat(PASSWORD_MIN)).ok, true);
  assert.equal(validateAccountPassword('a'.repeat(100)).ok, true);
  assert.equal(validateAccountPassword('a'.repeat(101)).ok, false);
  assert.equal(validateAccountPassword('      ').ok, false);
  assert.equal(validateAccountPassword('  senha  ').ok, true);
  assert.equal(validateAccountPassword(123456).ok, false);
});

test('validateRegister e validateLogin aceitam/rejeitam corpos', () => {
  const reg = validateRegister({ name: ' Ana ', password: 'segredo1' });
  assert.equal(reg.ok, true);
  assert.equal(reg.name, 'Ana');
  assert.equal(reg.key, 'ana');
  assert.equal(validateRegister({ name: 'ab', password: 'segredo1' }).ok, false);
  assert.equal(validateRegister({ name: 'Ana', password: '123' }).ok, false);
  assert.equal(validateRegister(null).ok, false);

  const log = validateLogin({ name: '  ANA ', password: 'x' });
  assert.equal(log.ok, true);
  assert.equal(log.key, 'ana');
  assert.equal(validateLogin({ name: '', password: 'x' }).ok, false);
  assert.equal(validateLogin({ name: 'Ana', password: '' }).ok, false);
  assert.equal(validateLogin({ name: 'Ana', password: 'x'.repeat(101) }).ok, false);
});

test('PBKDF2: hash com sal, verify aceita a senha certa e recusa a errada', async () => {
  const a = await hashPassword('segredo1');
  const b = await hashPassword('segredo1', a.salt, a.iterations);
  const c = await hashPassword('segredo2', a.salt, a.iterations);
  assert.match(a.salt, /^[0-9a-f]{32}$/);
  assert.match(a.hash, /^[0-9a-f]{64}$/);
  assert.equal(a.iterations, 100_000);
  assert.equal(a.hash, b.hash, 'mesmo sal + mesma senha = mesmo hash');
  assert.notEqual(a.hash, c.hash);

  const record = await buildAccountRecord({ name: 'Ana', key: 'ana', password: 'segredo1' });
  assert.equal(record.password, undefined, 'senha nunca fica no registro');
  assert.equal(await verifyPassword('segredo1', record), true);
  assert.equal(await verifyPassword('segredo2', record), false);
  assert.equal(await verifyPassword('segredo1', null), false);
  assert.equal(await verifyPassword('segredo1', { salt: 'x', hash: 'y' }), false);
});

test('tokens de sessão, bearer e perfil público', async () => {
  const t1 = makeSessionToken();
  const t2 = makeSessionToken();
  assert.match(t1, /^[0-9a-f]{64}$/);
  assert.notEqual(t1, t2);
  assert.equal(await hashSessionToken(t1), await hashSessionToken(t1));
  assert.notEqual(await hashSessionToken(t1), await hashSessionToken(t2));

  assert.equal(bearerToken(`Bearer ${t1}`), t1);
  assert.equal(bearerToken(`bearer ${t1}`), t1);
  assert.equal(bearerToken('Bearer curto'), '');
  assert.equal(bearerToken(''), '');
  assert.equal(bearerToken(`Basic ${t1}`), '');

  assert.equal(timingSafeEqual('abc', 'abc'), true);
  assert.equal(timingSafeEqual('abc', 'abd'), false);
  assert.equal(timingSafeEqual('abc', 'ab'), false);

  const record = { name: 'Ana', key: 'ana', salt: 's', hash: 'h', createdAt: '2026-01-01T00:00:00.000Z' };
  const profile = publicProfile(record);
  assert.deepEqual(profile, { name: 'Ana', createdAt: '2026-01-01T00:00:00.000Z' });
  assert.equal(publicProfile('{quebrado'), null);
  assert.equal(parseAccountRecord('{"name":"Ana"}'), null);
});

/* ---------- Worker + KV ---------- */

function fakeKV() {
  const map = new Map();
  return {
    map,
    async get(key) { return map.has(key) ? map.get(key) : null; },
    async put(key, value) { map.set(String(key), String(value)); },
    async delete(key) { map.delete(key); },
  };
}

const WORKER_URL = 'https://anime-desk-proxy.saguasclient.workers.dev';
const ORIGIN = 'https://s4guadin.github.io';

function authReq(pathname, init = {}) {
  return new Request(`${WORKER_URL}${pathname}`, {
    ...init,
    headers: { Origin: ORIGIN, ...(init.headers || {}) },
  });
}

function post(pathname, body, headers = {}) {
  return authReq(pathname, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}

test('Worker: sem KV responde 503 e preflight anuncia Authorization', async () => {
  const none = await worker.fetch(authReq('/api/auth/me'), {});
  assert.equal(none.status, 503);

  const pre = await worker.fetch(authReq('/api/auth/login', { method: 'OPTIONS' }), { COMMENTS: fakeKV() });
  assert.equal(pre.status, 204);
  assert.match(pre.headers.get('Access-Control-Allow-Headers') || '', /Authorization/);
});

test('Worker: criar perfil, duplicado (case-insensitive), login, me e logout', async () => {
  const kv = fakeKV();
  const env = { COMMENTS: kv };

  const created = await worker.fetch(post('/api/auth/register', { name: ' Ana ', password: 'segredo1' }), env);
  assert.equal(created.status, 201);
  const body = await created.json();
  assert.equal(body.profile.name, 'Ana');
  assert.match(body.token, /^[0-9a-f]{64}$/);

  // senha nunca é guardada em texto puro no KV
  const storedAccount = kv.map.get('acct:ana');
  assert.ok(storedAccount, 'conta gravada em acct:<chave>');
  assert.ok(!storedAccount.includes('segredo1'));
  assert.equal(JSON.parse(storedAccount).key, 'ana');
  assert.ok([...kv.map.keys()].some((key) => key.startsWith('sess:')));

  const dup = await worker.fetch(post('/api/auth/register', { name: 'ANA', password: 'outra123' }), env);
  assert.equal(dup.status, 409);
  assert.equal((await dup.json()).error, 'esse nome já está em uso');

  const short = await worker.fetch(post('/api/auth/register', { name: 'Bia', password: '123' }), env);
  assert.equal(short.status, 400);

  const wrong = await worker.fetch(post('/api/auth/login', { name: 'ana', password: 'errada99' }), env);
  assert.equal(wrong.status, 401);
  assert.equal((await wrong.json()).error, 'nome ou senha inválidos');

  const logged = await worker.fetch(post('/api/auth/login', { name: 'ANA', password: 'segredo1' }), env);
  assert.equal(logged.status, 200);
  const session = await logged.json();
  assert.equal(session.profile.name, 'Ana');
  assert.match(session.token, /^[0-9a-f]{64}$/);

  const me = await worker.fetch(authReq('/api/auth/me', { headers: { Authorization: `Bearer ${session.token}` } }), env);
  assert.equal(me.status, 200);
  assert.equal((await me.json()).profile.name, 'Ana');
  assert.equal(JSON.stringify(await (await worker.fetch(
    authReq('/api/auth/me', { headers: { Authorization: `Bearer ${session.token}` } }),
    env,
  )).json()).includes('hash'), false, 'hash/sal nunca saem na API');

  const noToken = await worker.fetch(authReq('/api/auth/me'), env);
  assert.equal(noToken.status, 401);

  const out = await worker.fetch(authReq('/api/auth/logout', {
    method: 'POST',
    headers: { Authorization: `Bearer ${session.token}` },
  }), env);
  assert.equal(out.status, 200);

  const after = await worker.fetch(authReq('/api/auth/me', { headers: { Authorization: `Bearer ${session.token}` } }), env);
  assert.equal(after.status, 401);

  const wrongMethod = await worker.fetch(authReq('/api/auth/register'), env);
  assert.equal(wrongMethod.status, 405);

  const badJson = await worker.fetch(authReq('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{quebrado',
  }), env);
  assert.equal(badJson.status, 400);
});

test('Worker: limite de tentativas de login por IP responde 429', async () => {
  const env = { COMMENTS: fakeKV() };
  const attempt = () => worker.fetch(post('/api/auth/login', { name: 'fantasma', password: 'qualquer1' }, {
    'CF-Connecting-IP': '203.0.113.77',
  }), env);

  for (let i = 0; i < AUTH_MAX_ATTEMPTS; i += 1) {
    const res = await attempt();
    assert.equal(res.status, 401);
  }
  const blocked = await attempt();
  assert.equal(blocked.status, 429);

  const otherIp = await worker.fetch(post('/api/auth/login', { name: 'fantasma', password: 'qualquer1' }, {
    'CF-Connecting-IP': '203.0.113.78',
  }), env);
  assert.equal(otherIp.status, 401);
});

/* ---------- store local (Node) ---------- */

test('createAccountStore grava, autentica, persiste e encerra sessão', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'anime-accounts-'));
  const file = path.join(dir, 'data', 'accounts.json');

  try {
    const store = createAccountStore(file);

    const invalid = await store.register({ name: 'x', password: 'segredo1' });
    assert.equal(invalid.ok, false);
    assert.equal(invalid.status, 400);

    const created = await store.register({ name: 'Ana', password: 'segredo1' });
    assert.equal(created.ok, true);
    assert.equal(created.status, 201);
    assert.equal(created.profile.name, 'Ana');
    assert.match(created.token, /^[0-9a-f]{64}$/);

    const dup = await store.register({ name: 'ana', password: 'outra123' });
    assert.equal(dup.ok, false);
    assert.equal(dup.status, 409);

    const raw = await readFile(file, 'utf8');
    assert.ok(!raw.includes('segredo1'), 'arquivo não guarda a senha em texto puro');
    const saved = JSON.parse(raw);
    const record = saved.accounts.ana;
    assert.equal(await verifyPassword('segredo1', record), true);
    assert.ok(Object.keys(saved.sessions).length >= 1);

    const wrong = await store.login({ name: 'ana', password: 'errada99' }, '1.1.1.1');
    assert.equal(wrong.ok, false);
    assert.equal(wrong.status, 401);

    const logged = await store.login({ name: 'ANA', password: 'segredo1' }, '1.1.1.1');
    assert.equal(logged.ok, true);
    assert.equal(logged.profile.name, 'Ana');

    const me = await store.me(`Bearer ${logged.token}`);
    assert.equal(me.ok, true);
    assert.equal(me.profile.name, 'Ana');
    assert.equal((await store.me('Bearer invalido')).status, 401);

    // nova instância lê o mesmo arquivo (persistência)
    const reopened = createAccountStore(file);
    assert.equal((await reopened.me(`Bearer ${logged.token}`)).profile.name, 'Ana');

    await reopened.logout(`Bearer ${logged.token}`);
    assert.equal((await reopened.me(`Bearer ${logged.token}`)).status, 401);
    assert.equal((await reopened.me(`Bearer ${created.token}`)).profile.name, 'Ana');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
