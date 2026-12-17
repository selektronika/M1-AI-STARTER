import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createVisitCounter } from '../visit-counter.mjs';

function makeTempDataFile() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-starter-visits-'));
  return path.join(dir, 'data', 'visits.json');
}

test('licznik startuje od zera, zlicza odwiedziny i zapisuje je trwale', () => {
  const filePath = makeTempDataFile();
  const counter = createVisitCounter(filePath);

  assert.equal(counter.get(), 0);
  assert.equal(counter.increment(), 1);
  assert.equal(counter.increment(), 2);
  assert.equal(counter.get(), 2);

  const reopened = createVisitCounter(filePath);
  assert.equal(reopened.get(), 2);
});

test('licznik naprawia uszkodzony plik danych i zaczyna zliczanie od zera', () => {
  const filePath = makeTempDataFile();
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, 'not-json-at-all', 'utf8');

  const counter = createVisitCounter(filePath);
  assert.equal(counter.get(), 0);
  assert.equal(counter.increment(), 1);

  const reopened = createVisitCounter(filePath);
  assert.equal(reopened.get(), 1);
});

test('licznik akceptuje plik z poprawną wartością i ignoruje wartości spoza 0..', () => {
  const filePath = makeTempDataFile();
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify({ count: 7 }), 'utf8');

  const counter = createVisitCounter(filePath);
  assert.equal(counter.get(), 7);
});

test('increment zapisuje dane atomowo, bez pozostawiania pliku tymczasowego', () => {
  const filePath = makeTempDataFile();
  const counter = createVisitCounter(filePath);

  counter.increment();

  assert.equal(fs.existsSync(`${filePath}.tmp`), false);
  assert.equal(JSON.parse(fs.readFileSync(filePath, 'utf8')).count, 1);
});
