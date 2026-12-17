import fs from 'node:fs';
import path from 'node:path';

// Minimalistyczny licznik odwiedzin oparty o jeden plik JSON.
// Zapis jest atomowy (tmp + rename), aby przerwany zapis nie uszkodził danych.
export function createVisitCounter(filePath) {
  let count = readCount(filePath);

  function readCount() {
    let raw;
    try {
      raw = fs.readFileSync(filePath, 'utf8');
    } catch (err) {
      if (err && err.code === 'ENOENT') return 0;
      throw err;
    }

    try {
      const parsed = JSON.parse(raw);
      if (
        parsed
        && typeof parsed === 'object'
        && !Array.isArray(parsed)
        && Number.isSafeInteger(parsed.count)
        && parsed.count >= 0
      ) {
        return parsed.count;
      }
    } catch {
      // Zapisujemy rozpoznawalny plik naprawczy i kontynuujemy od zera.
      writeCount(0);
      return 0;
    }

    writeCount(0);
    return 0;
  }

  function writeCount(nextCount) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const tmpPath = `${filePath}.tmp`;
    fs.writeFileSync(tmpPath, `${JSON.stringify({ count: nextCount })}\n`, 'utf8');
    fs.renameSync(tmpPath, filePath);
  }

  return {
    get() {
      return count;
    },
    increment() {
      count += 1;
      writeCount(count);
      return count;
    },
  };
}
