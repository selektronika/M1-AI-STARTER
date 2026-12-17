import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const html = fs.readFileSync(path.join(process.cwd(), 'index.html'), 'utf8');

function extractVisitCounterCode() {
  const start = html.indexOf('/* ===== LICZNIK ODWIEDZIN ===== */');
  const end = html.indexOf('/* ===== INICJALIZACJA ===== */');
  assert.ok(start !== -1 && end > start, 'nie znaleziono bloku licznika odwiedzin w index.html');
  return html.slice(start, end);
}

function createSandbox(options = {}) {
  const calls = [];
  const valueEl = { textContent: '—' };
  const sessionStore = new Map();

  const sandbox = {
    document: {
      getElementById(id) {
        if (id === 'visit-counter') return { id };
        if (id === 'visit-counter-value') return valueEl;
        return null;
      },
    },
    window: {
      location: { pathname: options.pathname || '/' },
      fetch(url, init) {
        calls.push({ url, method: init && init.method });
        const count = options.respond ? options.respond : 1;
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () => Promise.resolve({ count }),
        });
      },
      sessionStorage: {
        getItem(key) {
          return sessionStore.has(key) ? sessionStore.get(key) : null;
        },
        setItem(key, value) {
          sessionStore.set(key, value);
        },
      },
    },
    Intl,
  };

  const factory = new Function(
    'document',
    'window',
    'Intl',
    `${extractVisitCounterCode()}\nreturn { initVisitCounter, setVisitCounter, formatVisitCount, isMainPage };`
  );

  return { api: factory(sandbox.document, sandbox.window, sandbox.Intl), calls, valueEl, sessionStore };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

test('pierwsze wejście zlicza odwiedzinę (POST) i pokazuje liczbę z serwera', async () => {
  const sandbox = createSandbox({ respond: 7 });

  sandbox.api.initVisitCounter();
  await flush();

  assert.equal(sandbox.calls.length, 1);
  assert.equal(sandbox.calls[0].url, '/api/visits');
  assert.equal(sandbox.calls[0].method, 'POST');
  assert.equal(sandbox.valueEl.textContent, '7');
});

test('drugie wejście w tej samej sesji tylko odczytuje liczbę (GET)', async () => {
  const sandbox = createSandbox({ respond: 12 });

  sandbox.api.initVisitCounter();
  await flush();
  sandbox.api.initVisitCounter();
  await flush();

  assert.deepEqual(sandbox.calls.map((c) => c.method), ['POST', 'GET']);
  assert.equal(sandbox.valueEl.textContent, '12');
});

test('licznik formatuje liczby zgodnie z polską konwencją', () => {
  const sandbox = createSandbox();
  const format = new Intl.NumberFormat('pl-PL');

  assert.equal(sandbox.api.formatVisitCount(12345), format.format(12345));
  assert.equal(sandbox.api.formatVisitCount(1234), format.format(1234));
  assert.equal(sandbox.api.formatVisitCount(0), '0');
});

test('błąd API nie psuje strony — wartość zostaje jako „—"', async () => {
  const valueEl = { textContent: '—' };
  const factory = new Function(
    'document',
    'window',
    'Intl',
    `${extractVisitCounterCode()}\nreturn { initVisitCounter };`
  );
  const api = factory(
    {
      getElementById(id) {
        if (id === 'visit-counter') return { id };
        if (id === 'visit-counter-value') return valueEl;
        return null;
      },
    },
    {
      location: { pathname: '/' },
      fetch: () => Promise.reject(new Error('offline')),
      sessionStorage: { getItem: () => null, setItem: () => {} },
    },
    Intl
  );

  api.initVisitCounter();
  await flush();

  assert.equal(valueEl.textContent, '—');
});

test('licznik działa tylko na stronie głównej — podstrony go nie odpytują', async () => {
  const subpages = ['/slowownik', '/slowownik/', '/kompendium', '/providerzy', '/linki', '/dokumentacja'];

  for (const pathname of subpages) {
    const sandbox = createSandbox({ pathname });

    assert.equal(sandbox.api.isMainPage(), false, `pathname=${pathname} nie powinien być stroną główną`);

    sandbox.api.initVisitCounter();
    await flush();

    assert.equal(sandbox.calls.length, 0, `pathname=${pathname} nie powinien odpytywać API`);
    assert.equal(sandbox.valueEl.textContent, '—');
  }
});

test('strona główna i jej warianty są traktowane jako strona główna', () => {
  const mainPages = [
    '/',
    '/index.html',
    '/AI-dla-poczatkujacych/pierwsza-misja-PC',
    '/AI-dla-poczatkujacych/pierwsza-misja-PC/',
    '/zadanie-domowe-AI-1',
  ];

  for (const pathname of mainPages) {
    const sandbox = createSandbox({ pathname });
    assert.equal(sandbox.api.isMainPage(), true, `pathname=${pathname} powinien być stroną główną`);
  }
});
