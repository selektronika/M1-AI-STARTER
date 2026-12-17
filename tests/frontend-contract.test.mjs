import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const html = fs.readFileSync(path.join(process.cwd(), 'index.html'), 'utf8');
const serverCode = fs.readFileSync(path.join(process.cwd(), 'server.mjs'), 'utf8');

test('stopka ma element licznika odwiedzin i nie pokazuje wymyślonej wartości', () => {
  assert.match(html, /id="visit-counter"/);
  assert.match(html, /id="visit-counter-value"/);
  assert.equal(html.includes('Odwiedzin: 0'), false, 'startowa wartość powinna przyjść z API');
});

test('strona zapisuje odwiedzinę przez POST /api/visits i wyświetla licznik z serwera', () => {
  assert.match(html, /fetch\('\/api\/visits'/);
  assert.match(html, /method:\s*wasCountedInSession \? 'GET' : 'POST'/);
  assert.match(html, /visit-counter-value/);
});

test('licznik jest ograniczony do strony głównej (podstrony go nie odpytują)', () => {
  assert.match(html, /if \(!isMainPage\(\)\) return;/);
  assert.match(html, /'slowownik', 'kompendium', 'providerzy', 'linki', 'dokumentacja'/);
});

test('serwer obsługuje podstrony kursu i endpoint licznika', () => {
  assert.match(serverCode, /SUBPAGE_NAMES = \['slowownik', 'kompendium', 'providerzy', 'linki', 'dokumentacja'\]/);
  assert.match(serverCode, /if \(pathname !== '\/api\/visits'\) return false;/);
});

test('CSP pozwala na zapytanie fetch do własnego serwera', () => {
  assert.match(serverCode, /connect-src 'self'/);
});
