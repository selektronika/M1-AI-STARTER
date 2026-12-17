import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createAppServer } from '../server.mjs';

function makeApp() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-starter-server-'));
  const visitFilePath = path.join(dir, 'data', 'visits.json');
  return { dir, visitFilePath, app: createAppServer({ visitFilePath }) };
}

function startApp(testCtx) {
  const { dir, visitFilePath, app } = makeApp();
  testCtx.after(() => new Promise((resolve) => app.close(resolve)));
  return new Promise((resolve, reject) => {
    app.listen(0, '127.0.0.1', () => {
      resolve({ dir, visitFilePath, app, origin: `http://127.0.0.1:${app.address().port}` });
    });
    app.once('error', reject);
  });
}

async function request(origin, method, pathname) {
  const response = await fetch(`${origin}${pathname}`, {
    method,
    redirect: 'manual',
    signal: AbortSignal.timeout(3000),
  });
  return { status: response.status, headers: response.headers, body: await response.text() };
}

test('GET /api/visits zwraca aktualną liczbę odwiedzin w JSON', async (t) => {
  const { origin, visitFilePath } = await startApp(t);

  const response = await request(origin, 'GET', '/api/visits');

  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'application/json; charset=utf-8');
  assert.deepEqual(JSON.parse(response.body), { count: 0 });
  assert.equal(fs.existsSync(visitFilePath), false, 'odczyt nie powinien tworzyć pliku');
});

test('POST /api/visits zwiększa licznik o jeden i wynik pozostaje trwały', async (t) => {
  const { origin, visitFilePath } = await startApp(t);

  const first = await request(origin, 'POST', '/api/visits');
  const second = await request(origin, 'POST', '/api/visits');
  const after = await request(origin, 'GET', '/api/visits');

  assert.equal(first.status, 200);
  assert.equal(first.headers.get('content-type'), 'application/json; charset=utf-8');
  assert.deepEqual(JSON.parse(first.body), { count: 1 });
  assert.deepEqual(JSON.parse(second.body), { count: 2 });
  assert.deepEqual(JSON.parse(after.body), { count: 2 });
  assert.equal(JSON.parse(fs.readFileSync(visitFilePath, 'utf8')).count, 2);
});

test('znane trasy HTML nadal zwracają stronę, a nieznana trasa zwraca 404', async (t) => {
  const { origin } = await startApp(t);

  const page = await request(origin, 'GET', '/');
  const notFound = await request(origin, 'GET', '/nie-istnieje');

  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-type') || '', /text\/html/);
  assert.equal(notFound.status, 404);
});
