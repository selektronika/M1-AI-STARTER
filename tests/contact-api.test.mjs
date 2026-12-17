import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createAppServer } from '../server.mjs';

const VALID_BODY = {
  name: 'Jan Kowalski',
  email: 'jan@example.com',
  subject: 'Konsultacja',
  message: 'Chcę nauczyć się podstaw AI.',
  company: '',
};

async function startApp(testCtx, options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-starter-contact-api-'));
  const contactFilePath = path.join(dir, 'data', 'messages.jsonl');
  const app = createAppServer({ contactFilePath, ...options });
  testCtx.after(() => new Promise((resolve) => app.close(resolve)));
  return new Promise((resolve, reject) => {
    app.listen(0, '127.0.0.1', () => {
      resolve({ contactFilePath, origin: `http://127.0.0.1:${app.address().port}` });
    });
    app.once('error', reject);
  });
}

async function postContact(origin, body, ip = '198.51.100.1') {
  const response = await fetch(`${origin}/api/contact`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ip },
    body: JSON.stringify(body),
    redirect: 'manual',
    signal: AbortSignal.timeout(3000),
  });
  return { status: response.status, body: await response.text() };
}

function readMessages(filePath) {
  return fs
    .readFileSync(filePath, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

test('POST /api/contact z poprawnymi danymi zapisuje wiadomość na serwerze', async (t) => {
  const { origin, contactFilePath } = await startApp(t);

  const response = await postContact(origin, VALID_BODY);

  assert.equal(response.status, 200);
  const data = JSON.parse(response.body);
  assert.equal(data.ok, true);
  assert.equal(data.delivery, 'stored');

  const messages = readMessages(contactFilePath);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].name, VALID_BODY.name);
  assert.equal(messages[0].email, VALID_BODY.email);
  assert.equal(messages[0].subject, VALID_BODY.subject);
  assert.equal(messages[0].message, VALID_BODY.message);
  assert.equal(messages[0].ip, '198.51.100.1');
});

test('POST /api/contact odrzuca puste pola i niezapisuje niczego', async (t) => {
  const { origin, contactFilePath } = await startApp(t);

  const response = await postContact(origin, { ...VALID_BODY, name: '   ' });

  assert.equal(response.status, 400);
  assert.equal(JSON.parse(response.body).error, 'Podaj swoje imię i nazwisko.');
  assert.equal(fs.existsSync(contactFilePath), false);
});

test('POST /api/contact odrzuca błędny adres e-mail', async (t) => {
  const { origin, contactFilePath } = await startApp(t);

  const response = await postContact(origin, { ...VALID_BODY, email: 'nie-email' });

  assert.equal(response.status, 400);
  assert.equal(JSON.parse(response.body).error, 'Podaj poprawny adres e-mail.');
  assert.equal(fs.existsSync(contactFilePath), false);
});

test('POST /api/contact odrzuca zbyt długą wiadomość', async (t) => {
  const { origin, contactFilePath } = await startApp(t);

  const response = await postContact(origin, { ...VALID_BODY, message: 'x'.repeat(5001) });

  assert.equal(response.status, 400);
  assert.match(JSON.parse(response.body).error, /za długa/i);
  assert.equal(fs.existsSync(contactFilePath), false);
});

test('pole honeypot (company) — odpowiedź wygląda na sukces, ale wiadomość nie jest zapisywana', async (t) => {
  const { origin, contactFilePath } = await startApp(t);

  const response = await postContact(origin, { ...VALID_BODY, company: 'spam-bot.com' });

  assert.equal(response.status, 200);
  assert.equal(JSON.parse(response.body).ok, true);
  assert.equal(fs.existsSync(contactFilePath), false, 'honeypot nie powinien niczego zapisywać');
});

test('limit antyspamowy — czwarta wiadomość z tego samego IP w oknie czasowym dostaje 429', async (t) => {
  const { origin, contactFilePath } = await startApp(t);

  for (let i = 0; i < 3; i++) {
    const ok = await postContact(origin, VALID_BODY);
    assert.equal(ok.status, 200, `wiadomość ${i + 1} powinna przejść`);
  }
  const limited = await postContact(origin, VALID_BODY);
  assert.equal(limited.status, 429);
  assert.match(JSON.parse(limited.body).error, /spróbuj ponownie/i);

  const otherIp = await postContact(origin, VALID_BODY, '203.0.113.7');
  assert.equal(otherIp.status, 200, 'inny adres IP nie podlega limitowi pierwszego IP');
  assert.equal(readMessages(contactFilePath).length, 4);
});

test('skonfigurowany mailer dostaje wiadomość i odpowiedź ma delivery=sent', async (t) => {
  const sent = [];
  const { origin } = await startApp(t, {
    mailer: async (entry) => {
      sent.push(entry);
    },
  });

  const response = await postContact(origin, VALID_BODY);

  assert.equal(response.status, 200);
  assert.equal(JSON.parse(response.body).delivery, 'sent');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].email, VALID_BODY.email);
  assert.equal(sent[0].message, VALID_BODY.message);
});

test('błąd wysyłki e-maila nie gubi wiadomości — pozostaje zapisana, delivery=stored', async (t) => {
  const { origin, contactFilePath } = await startApp(t, {
    mailer: async () => {
      throw new Error('SMTP down');
    },
  });

  const response = await postContact(origin, VALID_BODY);

  assert.equal(response.status, 200);
  assert.equal(JSON.parse(response.body).delivery, 'stored');
  assert.equal(readMessages(contactFilePath).length, 1);
});

test('GET /api/contact jest niedozwolony (405)', async (t) => {
  const { origin } = await startApp(t);

  const response = await fetch(`${origin}/api/contact`, {
    redirect: 'manual',
    signal: AbortSignal.timeout(3000),
  });

  assert.equal(response.status, 405);
});

test('zbyt duże body zapytania dostaje 413', async (t) => {
  const { origin } = await startApp(t);

  const response = await fetch(`${origin}/api/contact`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...VALID_BODY, message: 'x'.repeat(100000) }),
    signal: AbortSignal.timeout(3000),
  });

  assert.equal(response.status, 413);
});
