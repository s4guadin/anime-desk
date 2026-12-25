import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import worker from '../worker/worker.js';
import { createCommentStore } from '../src/comments.js';
import {
  COMMENTS_PER_ANIME,
  COMMENT_NAME_MAX,
  COMMENT_TEXT_MAX,
  COMMENT_TEXT_MIN,
  hashIp,
  makeCommentId,
  normalizeComment,
  parseCommentList,
  validateComment,
} from '../shared/comments.js';

/* ---------- regras puras ---------- */

test('validateComment limpa nome/texto e recusa vazios e limites', () => {
  const ok = validateComment({ name: '  Ana   Maria  ', text: '  olá\r\nmundo\r\n\r\n\r\nfim  ' });
  assert.equal(ok.ok, true);
  assert.equal(ok.name, 'Ana Maria');
  assert.equal(ok.text, 'olá\nmundo\n\nfim');

  assert.equal(validateComment({ name: '', text: 'oi' }).ok, false);
  assert.equal(validateComment({ name: 'Ana', text: '   ' }).ok, false);
  assert.equal(validateComment({ name: 'Ana', text: 'a'.repeat(COMMENT_TEXT_MIN - 1) }).ok, false);
  assert.equal(validateComment({ name: 'Ana', text: 'a'.repeat(COMMENT_TEXT_MIN) }).ok, true);
  assert.equal(validateComment({ name: 'Ana', text: 'a'.repeat(COMMENT_TEXT_MAX) }).ok, true);
  assert.equal(validateComment({ name: 'Ana', text: 'a'.repeat(COMMENT_TEXT_MAX + 1) }).ok, false);
  assert.equal(validateComment({ name: 'a'.repeat(COMMENT_NAME_MAX + 1), text: 'oi' }).ok, false);
  assert.equal(validateComment(null).ok, false);
});

test('validateComment remove caracteres de controle', () => {
  const out = validateComment({ name: 'A\u0000na\u0007', text: 'oi\u0000\u001F tudo bem' });
  assert.equal(out.ok, true);
  assert.equal(out.name, 'Ana');
  assert.equal(out.text, 'oi tudo bem');
  assert.ok(!/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(out.text));
});

test('normalizeComment, makeCommentId e parseCommentList toleram lixo', () => {
  const c = normalizeComment({ name: ' Bia ', text: ' texto ', at: 1700000000000 });
  assert.equal(c.name, 'Bia');
  assert.equal(c.text, 'texto');
  assert.match(c.id, /^[a-z0-9]+-[a-z0-9]{1,6}$/);
  assert.notEqual(makeCommentId(), makeCommentId());
  assert.equal(normalizeComment({ name: '', text: 'x' }), null);
  assert.equal(normalizeComment('nada'), null);

  assert.deepEqual(parseCommentList('{quebrado'), []);
  assert.deepEqual(parseCommentList(null), []);
  assert.deepEqual(parseCommentList('{"a":1}'), []);
  assert.equal(parseCommentList([{ name: 'A', text: 'ok' }, null, { name: 'B', text: '' }]).length, 1);

  const many = Array.from({ length: COMMENTS_PER_ANIME + 5 }, (_, i) => ({ name: 'N', text: `texto ${i}` }));
  assert.equal(parseCommentList(JSON.stringify(many)).length, COMMENTS_PER_ANIME);
});

test('hashIp é determinístico, curto e hexadecimal', async () => {
  const a = await hashIp('203.0.113.9');
  const b = await hashIp('203.0.113.9');
  const c = await hashIp('203.0.113.10');
  assert.equal(a, b);
  assert.notEqual(a, c);
  assert.match(a, /^[0-9a-f]{16}$/);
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

function commentReq(pathname, init = {}) {
  return new Request(`${WORKER_URL}${pathname}`, {
    ...init,
    headers: { Origin: ORIGIN, ...(init.headers || {}) },
  });
}

test('Worker: sem binding COMMENTS responde 503', async () => {
  const res = await worker.fetch(commentReq('/api/comments/abc'), {});
  assert.equal(res.status, 503);
});

test('Worker: GET lista vazia, POST cria, GET devolve na ordem mais recente', async () => {
  const kv = fakeKV();
  const env = { COMMENTS: kv };

  const empty = await worker.fetch(commentReq('/api/comments/abc'), env);
  assert.equal(empty.status, 200);
  assert.deepEqual(await empty.json(), { comments: [], total: 0 });

  const first = await worker.fetch(commentReq('/api/comments/abc', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '198.51.100.1' },
    body: JSON.stringify({ name: 'Ana', text: 'Primeiro comentário' }),
  }), env);
  assert.equal(first.status, 201);
  const firstBody = await first.json();
  assert.equal(firstBody.comment.name, 'Ana');
  assert.equal(firstBody.comment.text, 'Primeiro comentário');
  assert.equal(firstBody.total, 1);

  const second = await worker.fetch(commentReq('/api/comments/abc', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '198.51.100.2' },
    body: JSON.stringify({ name: 'Bia', text: '<b>oi</b>' }),
  }), env);
  assert.equal(second.status, 201);

  const list = await (await worker.fetch(commentReq('/api/comments/abc'), env)).json();
  assert.equal(list.total, 2);
  assert.deepEqual(list.comments.map((c) => c.name), ['Bia', 'Ana']);
  assert.equal(list.comments[0].text, '<b>oi</b>', 'texto é guardado cru; a UI escapa');

  // outro anime não vê os comentários
  const other = await (await worker.fetch(commentReq('/api/comments/xyz'), env)).json();
  assert.equal(other.total, 0);
});

test('Worker: POST valida corpo, JSON e id; método errado é 405', async () => {
  const env = { COMMENTS: fakeKV() };

  const badJson = await worker.fetch(commentReq('/api/comments/abc', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{não é json',
  }), env);
  assert.equal(badJson.status, 400);
  assert.equal((await badJson.json()).error, 'json inválido');

  const noName = await worker.fetch(commentReq('/api/comments/abc', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: '', text: 'oi' }),
  }), env);
  assert.equal(noName.status, 400);

  const shortText = await worker.fetch(commentReq('/api/comments/abc', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Ana', text: 'a' }),
  }), env);
  assert.equal(shortText.status, 400);

  const badId = await worker.fetch(commentReq('/api/comments/..%2Fetc'), env);
  assert.equal(badId.status, 400);

  const put = await worker.fetch(commentReq('/api/comments/abc', { method: 'PUT' }), env);
  assert.equal(put.status, 405);
});

test('Worker: limite de um comentário a cada 15s por IP', async () => {
  const env = { COMMENTS: fakeKV() };
  const make = (ip) => worker.fetch(commentReq('/api/comments/abc', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip },
    body: JSON.stringify({ name: 'Ana', text: 'comentário válido' }),
  }), env);

  const first = await make('203.0.113.50');
  assert.equal(first.status, 201);

  const second = await make('203.0.113.50');
  assert.equal(second.status, 429);

  const otherIp = await make('203.0.113.51');
  assert.equal(otherIp.status, 201);
});

test('Worker: preflight de comentários anuncia POST', async () => {
  const res = await worker.fetch(commentReq('/api/comments/abc', { method: 'OPTIONS' }), { COMMENTS: fakeKV() });
  assert.equal(res.status, 204);
  assert.match(res.headers.get('Access-Control-Allow-Methods') || '', /POST/);
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), ORIGIN);
});

/* ---------- store local (Node) ---------- */

test('createCommentStore grava, lista, persiste e aplica rate limit', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'anime-comments-'));
  const file = path.join(dir, 'data', 'comments.json');

  try {
    const store = createCommentStore(file);

    assert.deepEqual(await store.list('abc'), []);

    const invalid = await store.add('abc', { name: '', text: 'oi' }, '1.1.1.1');
    assert.equal(invalid.ok, false);
    assert.equal(invalid.status, 400);

    const ok = await store.add('abc', { name: ' Ana ', text: ' Olá mundo ' }, '1.1.1.1');
    assert.equal(ok.ok, true);
    assert.equal(ok.comment.name, 'Ana');
    assert.equal(ok.comment.text, 'Olá mundo');

    const limited = await store.add('abc', { name: 'Ana', text: 'de novo' }, '1.1.1.1');
    assert.equal(limited.ok, false);
    assert.equal(limited.status, 429);

    const otherIp = await store.add('abc', { name: 'Bia', text: 'Outro ip' }, '1.1.1.2');
    assert.equal(otherIp.ok, true);

    const listed = await store.list('abc');
    assert.deepEqual(listed.map((c) => c.name), ['Bia', 'Ana']);

    // nova instância lê o mesmo arquivo
    const reloaded = createCommentStore(file);
    assert.equal((await reloaded.list('abc')).length, 2);
    assert.deepEqual(await reloaded.list('outro'), []);

    const raw = JSON.parse(await readFile(file, 'utf8'));
    assert.equal(raw.abc.length, 2);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('createCommentStore tolera arquivo corrompido e limita por anime', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'anime-comments-'));
  const file = path.join(dir, 'comments.json');

  try {
    await writeFile(file, '{quebrado', 'utf8');
    const store = createCommentStore(file);
    assert.deepEqual(await store.list('abc'), []);

    for (let i = 0; i < COMMENTS_PER_ANIME + 3; i += 1) {
      const out = await store.add('abc', { name: `N${i}`, text: `texto ${i}` }, `10.0.0.${i}`);
      assert.equal(out.ok, true);
    }
    const list = await store.list('abc');
    assert.equal(list.length, COMMENTS_PER_ANIME);
    assert.equal(list[0].name, `N${COMMENTS_PER_ANIME + 2}`);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
