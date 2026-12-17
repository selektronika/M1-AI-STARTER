import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

// Magazyn wiadomości z formularza kontaktowego: plik JSONL (jedna wiadomość na linię).
// Zapis jest atomowy (tmp + rename), a uszkodzone linie są pomijane przy odczycie.
export function createContactStore(filePath) {
  function readAll() {
    let raw;
    try {
      raw = fs.readFileSync(filePath, 'utf8');
    } catch (err) {
      if (err && err.code === 'ENOENT') return [];
      throw err;
    }

    const entries = [];
    for (const line of raw.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        const parsed = JSON.parse(trimmed);
        if (parsed && typeof parsed === 'object') entries.push(parsed);
      } catch {
        // Uszkodzona linia nie wywraca całego magazynu — pomijamy ją.
      }
    }
    return entries;
  }

  function save(entry) {
    const record = { ...entry, id: randomUUID(), createdAt: new Date().toISOString() };
    const lines = readAll()
      .map((existing) => JSON.stringify(existing))
      .concat(JSON.stringify(record));

    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const tmpPath = `${filePath}.tmp`;
    fs.writeFileSync(tmpPath, `${lines.join('\n')}\n`, 'utf8');
    fs.renameSync(tmpPath, filePath);
    return record;
  }

  function countRecent(ip, windowMs, now = Date.now()) {
    const threshold = now - windowMs;
    return readAll().filter((entry) => {
      if (entry.ip !== ip) return false;
      const createdAt = Date.parse(entry.createdAt);
      return Number.isFinite(createdAt) && createdAt > threshold;
    }).length;
  }

  return { readAll, save, countRecent };
}
