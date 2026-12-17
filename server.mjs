import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createVisitCounter } from './visit-counter.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const HOST = process.env.HOST || '127.0.0.1';
const PORT = Number(process.env.PORT || 3001);
const INDEX_PATH = path.join(__dirname, 'index.html');
const DEFAULT_VISITS_PATH = path.join(__dirname, 'data', 'visits.json');

const SUBPAGE_NAMES = ['slowownik', 'kompendium', 'providerzy', 'linki', 'dokumentacja'];

const HTML_ROUTES = new Set([
  '/',
  '/index.html',
  '/AI-dla-poczatkujacych/pierwsza-misja-PC',
  '/AI-dla-poczatkujacych/pierwsza-misja-PC/',
  '/AI-dla-poczatkujacych/pierwsza-misja-PC/index.html',
  // Krótszy, alternatywny adres tej samej strony (pierwsze zadanie domowe AI).
  '/zadanie-domowe-AI-1',
  '/zadanie-domowe-AI-1/',
  '/zadanie-domowe-AI-1/index.html',
]);

// Podstrony (all-in-one nie działa — user chce osobne widoki).
// Serwujemy TEN SAM index.html; router po location.pathname jest po stronie
// klienta. Pokrywamy obie formy: gołe (subdomena) i prefiksowane (m1...).
for (const sub of SUBPAGE_NAMES) {
  HTML_ROUTES.add(`/${sub}`);
  HTML_ROUTES.add(`/${sub}/`);
  HTML_ROUTES.add(`/zadanie-domowe-AI-1/${sub}`);
  HTML_ROUTES.add(`/zadanie-domowe-AI-1/${sub}/`);
  HTML_ROUTES.add(`/AI-dla-poczatkujacych/pierwsza-misja-PC/${sub}`);
  HTML_ROUTES.add(`/AI-dla-poczatkujacych/pierwsza-misja-PC/${sub}/`);
}

const CSP_HEADER = [
  "default-src 'none'",
  "style-src 'unsafe-inline' https://fonts.googleapis.com",
  'font-src https://fonts.gstatic.com',
  "script-src 'unsafe-inline'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'self'",
].join('; ');

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'SAMEORIGIN',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
};

let cachedHtml = null;
let cachedMtimeMs = -1;
let cachedEtag = '';

function getIndexPayload() {
  const stat = fs.statSync(INDEX_PATH);
  if (cachedHtml === null || stat.mtimeMs !== cachedMtimeMs) {
    cachedHtml = fs.readFileSync(INDEX_PATH);
    cachedMtimeMs = stat.mtimeMs;
    cachedEtag = `W/"${stat.size.toString(16)}-${Math.trunc(stat.mtimeMs).toString(16)}"`;
  }
  return { body: cachedHtml, etag: cachedEtag };
}

function sendText(res, method, status, body, extraHeaders = {}) {
  const payload = Buffer.from(body, 'utf8');
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': payload.length,
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(method === 'HEAD' ? undefined : payload);
}

function sendJson(res, method, status, value) {
  const payload = Buffer.from(JSON.stringify(value), 'utf8');
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': payload.length,
    'Cache-Control': 'no-store',
  });
  res.end(method === 'HEAD' ? undefined : payload);
}

function handleVisitRequest(pathname, req, res, method, visitCounter) {
  // Licznik odwiedzin działa TYLKO na stronie głównej (/api/visits).
  // Podstrony (/slowownik, /kompendium, …) mają własne widoki bez licznika.
  if (pathname !== '/api/visits') return false;

  if (method === 'GET' || method === 'HEAD') {
    sendJson(res, method, 200, { count: visitCounter.get() });
    return true;
  }

  if (method === 'POST') {
    try {
      sendJson(res, method, 200, { count: visitCounter.increment() });
    } catch (err) {
      console.error('[ai-pierwsza-misja-pc] Failed to persist visit count:', err);
      sendJson(res, method, 500, { error: 'Nie udało się zapisać licznika odwiedzin.' });
    }
    return true;
  }

  sendText(res, method, 405, 'Method Not Allowed\n', { Allow: 'GET, HEAD, POST' });
  return true;
}

export function createAppServer(options = {}) {
  const visitCounter = createVisitCounter(
    options.visitFilePath || process.env.VISITS_FILE || DEFAULT_VISITS_PATH,
  );

  const server = http.createServer((req, res) => {
    const method = req.method || 'GET';

    let pathname = '/';
    try {
      pathname = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`).pathname;
    } catch {
      sendText(res, method, 400, 'Bad Request\n');
      return;
    }

    if (handleVisitRequest(pathname, req, res, method, visitCounter)) return;

    if (method !== 'GET' && method !== 'HEAD') {
      sendText(res, method, 405, 'Method Not Allowed\n', { Allow: 'GET, HEAD' });
      return;
    }

    if (pathname === '/health') {
      sendJson(res, method, 200, { status: 'ok', service: 'ai-pierwsza-misja-pc' });
      return;
    }

    if (HTML_ROUTES.has(pathname)) {
      try {
        const { body, etag } = getIndexPayload();
        if (req.headers['if-none-match'] === etag) {
          res.writeHead(304, {
            ...SECURITY_HEADERS,
            'Content-Security-Policy': CSP_HEADER,
            'Cache-Control': 'public, max-age=300',
            ETag: etag,
          });
          res.end();
          return;
        }

        res.writeHead(200, {
          ...SECURITY_HEADERS,
          'Content-Security-Policy': CSP_HEADER,
          'Content-Type': 'text/html; charset=utf-8',
          'Content-Length': body.length,
          'Cache-Control': 'public, max-age=300',
          ETag: etag,
        });
        res.end(method === 'HEAD' ? undefined : body);
        return;
      } catch (err) {
        sendText(res, method, 500, 'Internal Server Error\n');
        console.error('[ai-pierwsza-misja-pc] Failed to read index.html:', err);
        return;
      }
    }

    sendText(res, method, 404, 'Not Found\n');
  });

  return server;
}

function isMainModule() {
  return process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
}

if (isMainModule()) {
  // Wstępne załadowanie przy starcie, aby od razu wykryć brak pliku.
  getIndexPayload();

  const server = createAppServer();
  server.listen(PORT, HOST, () => {
    console.log(`[ai-pierwsza-misja-pc] Listening on http://${HOST}:${PORT}`);
  });

  function shutdown(signal) {
    console.log(`[ai-pierwsza-misja-pc] Received ${signal}, shutting down...`);
    server.close(() => {
      process.exit(0);
    });
  }

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}
