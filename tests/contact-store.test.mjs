import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createContactStore } from '../contact-store.mjs';

function makeTempMessagesFile() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-starter-contact-'));
  return path.join(dir, 'data', 'messages.jsonl');
}

test('save trwale zapisuje wiadomość z id i znacznikiem czasu', () => {
  const filePath = makeTempMessagesFile();
  const store = createContactStore(filePath);

  const entry = store.save({
    name: 'Jan Kowalski',
    email: 'jan@example.com',
    subject: 'Konsultacja M1 AI STARTER',
    message: 'Chcę zacząć naukę AI.',
    ip: '203.0.113.10',
  });

  assert.ok(entry.id, 'zapisana wiadomość powinna mieć id');
  assert.ok(entry.createdAt, 'zapisana wiadomość powinna mieć createdAt');
  assert.deepEqual(store.readAll().map((m) => m.email), ['jan@example.com']);

  const reopened = createContactStore(filePath);
  assert.equal(reopened.readAll().length, 1);
  assert.equal(reopened.readAll()[0].name, 'Jan Kowalski');
});

test('kolejne zapisy dopisują wiadomości i nie pozostawiają pliku tymczasowego', () => {
  const filePath = makeTempMessagesFile();
  const store = createContactStore(filePath);

  store.save({ name: 'A', email: 'a@x.pl', subject: 'S1', message: 'M1', ip: '10.0.0.1' });
  store.save({ name: 'B', email: 'b@x.pl', subject: 'S2', message: 'M2', ip: '10.0.0.1' });

  assert.equal(store.readAll().length, 2);
  assert.equal(fs.existsSync(`${filePath}.tmp`), false);
});

test('uszkodzony plik danych nie wywraca zapisu — startuje od pustej listy', () => {
  const filePath = makeTempMessagesFile();
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, 'not-json-at-all', 'utf8');

  const store = createContactStore(filePath);
  assert.deepEqual(store.readAll(), []);

  store.save({ name: 'A', email: 'a@x.pl', subject: 'S', message: 'M', ip: '10.0.0.1' });
  assert.equal(store.readAll().length, 1);
});

test('countRecent liczy tylko wiadomości danego IP w oknie czasowym', () => {
  const filePath = makeTempMessagesFile();
  const store = createContactStore(filePath);

  store.save({ name: 'A', email: 'a@x.pl', subject: 'S', message: 'M', ip: '10.0.0.1' });
  store.save({ name: 'B', email: 'b@x.pl', subject: 'S', message: 'M', ip: '10.0.0.2' });

  const now = Date.now();
  assert.equal(store.countRecent('10.0.0.1', 10 * 60 * 1000, now), 1);
  assert.equal(store.countRecent('10.0.0.2', 10 * 60 * 1000, now), 1);
  assert.equal(store.countRecent('10.0.0.3', 10 * 60 * 1000, now), 0);
  assert.equal(store.countRecent('10.0.0.1', 10 * 60 * 1000, now + 11 * 60 * 1000), 0);
});
