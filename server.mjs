import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const HOST = process.env.HOST || '127.0.0.1';
const PORT = Number(process.env.PORT || 3001);
const INDEX_PATH = path.join(__dirname, 'index.html');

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

const CSP_HEADER = [
  "default-src 'none'",
  "style-src 'unsafe-inline' https://fonts.googleapis.com",
  'font-src https://fonts.gstatic.com',
  "script-src 'unsafe-inline'",
  "img-src 'self' data:",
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

// Wstępne załadowanie przy starcie, aby od razu wykryć brak pliku
getIndexPayload();

const server = http.createServer((req, res) => {
  const method = req.method || 'GET';

  if (method !== 'GET' && method !== 'HEAD') {
    const msg = Buffer.from('Method Not Allowed\n', 'utf8');
    res.writeHead(405, {
      ...SECURITY_HEADERS,
      Allow: 'GET, HEAD',
      'Content-Type': 'text/plain; charset=utf-8',
      'Content-Length': msg.length,
      'Cache-Control': 'no-store',
    });
    res.end(msg);
    return;
  }

  let pathname = '/';
  try {
    pathname = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`).pathname;
  } catch {
    const msg = Buffer.from('Bad Request\n', 'utf8');
    res.writeHead(400, {
      ...SECURITY_HEADERS,
      'Content-Type': 'text/plain; charset=utf-8',
      'Content-Length': msg.length,
    });
    res.end(method === 'HEAD' ? undefined : msg);
    return;
  }

  if (pathname === '/health') {
    const body = Buffer.from(
      JSON.stringify({ status: 'ok', service: 'ai-pierwsza-misja-pc' }),
      'utf8'
    );
    res.writeHead(200, {
      ...SECURITY_HEADERS,
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': body.length,
      'Cache-Control': 'no-store',
    });
    res.end(method === 'HEAD' ? undefined : body);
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
      const msg = Buffer.from('Internal Server Error\n', 'utf8');
      res.writeHead(500, {
        ...SECURITY_HEADERS,
        'Content-Type': 'text/plain; charset=utf-8',
        'Content-Length': msg.length,
        'Cache-Control': 'no-store',
      });
      res.end(method === 'HEAD' ? undefined : msg);
      console.error('[ai-pierwsza-misja-pc] Failed to read index.html:', err);
      return;
    }
  }

  const notFound = Buffer.from('Not Found\n', 'utf8');
  res.writeHead(404, {
    ...SECURITY_HEADERS,
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': notFound.length,
    'Cache-Control': 'no-store',
  });
  res.end(method === 'HEAD' ? undefined : notFound);
});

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
