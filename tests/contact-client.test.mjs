import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const html = fs.readFileSync(path.join(process.cwd(), 'index.html'), 'utf8');

function extractContactClientCode() {
  const start = html.indexOf('/* ===== KONTAKT: WYSYŁKA NA SERWER ===== */');
  const end = html.indexOf('/* ===== KONIEC KONTAKTU ===== */');
  assert.ok(start !== -1 && end > start, 'nie znaleziono bloku wysyłki kontaktowej w index.html');
  return html.slice(start, end);
}

function makeApi(fetchImpl) {
  const factory = new Function(
    'window',
    `${extractContactClientCode()}\nreturn { validateContactInput, postContactMessage };`
  );
  return factory({ fetch: fetchImpl });
}

const VALID = { name: 'Jan Kowalski', email: 'jan@example.com', subject: 'S', message: 'M', company: '' };

test('formularz kontaktowy ma pole honeypot i wysyła dane na POST /api/contact', () => {
  assert.match(html, /id="contact-company"/);
  assert.match(html, /fetch\('\/api\/contact'/);
  assert.equal(
    html.includes('strona nie przesyła danych na serwer'),
    false,
    'opis nie może twierdzić, że strona nie przesyła danych na serwer'
  );
});

test('walidacja po stronie klienta wskazuje brakujące pola', () => {
  const api = makeApi(() => Promise.reject(new Error('nie powinno być wywołane')));

  assert.equal(api.validateContactInput({ ...VALID, name: '  ' }).field, 'name');
  assert.equal(api.validateContactInput({ ...VALID, email: '' }).field, 'email');
  assert.equal(api.validateContactInput({ ...VALID, email: 'zly-adres' }).field, 'email');
  assert.equal(api.validateContactInput({ ...VALID, subject: '' }).field, 'subject');
  assert.equal(api.validateContactInput({ ...VALID, message: '' }).field, 'message');
  assert.equal(api.validateContactInput(VALID), null);
});

test('postContactMessage wysyła JSON z wszystkimi polami na /api/contact', async () => {
  const calls = [];
  const api = makeApi((url, init) => {
    calls.push({ url, init });
    return Promise.resolve({ ok: true, json: () => Promise.resolve({ ok: true, delivery: 'stored' }) });
  });

  let successData = null;
  await api.postContactMessage(VALID, {
    onSuccess: (data) => { successData = data; },
    onError: () => assert.fail('nie powinno być błędu'),
  });

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/api/contact');
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.headers['Content-Type'], 'application/json');
  const payload = JSON.parse(calls[0].init.body);
  assert.deepEqual(payload, VALID);
  assert.equal(successData.delivery, 'stored');
});

test('błąd serwera (np. 429 lub 500) pokazuje komunikat o niepowodzeniu', async () => {
  const api = makeApi(() =>
    Promise.resolve({ ok: false, json: () => Promise.resolve({ error: 'Spróbuj ponownie.' }) })
  );

  let errorMessage = null;
  await api.postContactMessage(VALID, {
    onSuccess: () => assert.fail('nie powinno być sukcesu'),
    onError: (message) => { errorMessage = message; },
  });

  assert.match(errorMessage, /nie udało się wysłać/i);
});

test('brak połączenia z serwerem pokazuje komunikat i podaje adres e-mail jako plan B', async () => {
  const api = makeApi(() => Promise.reject(new Error('offline')));

  let errorMessage = null;
  await api.postContactMessage(VALID, {
    onSuccess: () => assert.fail('nie powinno być sukcesu'),
    onError: (message) => { errorMessage = message; },
  });

  assert.match(errorMessage, /nie udało się wysłać/i);
  assert.match(errorMessage, /info@selektronika\.pl/);
});
