import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createVisitCounter } from './visit-counter.mjs';
import { createContactStore } from './contact-store.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const HOST = process.env.HOST || '127.0.0.1';
const PORT = Number(process.env.PORT || 3001);
const INDEX_PATH = path.join(__dirname, 'index.html');
const DEFAULT_VISITS_PATH = path.join(__dirname, 'data', 'visits.json');
const DEFAULT_MESSAGES_PATH = path.join(__dirname, 'data', 'messages.jsonl');

const CONTACT_BODY_LIMIT = 64 * 1024;
const CONTACT_WINDOW_MS = 10 * 60 * 1000;
const CONTACT_MAX_PER_WINDOW = 3;
const CONTACT_MESSAGE_MAX = 5000;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function brevoSmtpMailer(env, loadNodemailer) {
  const to = env.CONTACT_TO || 'info@selektronika.pl';
  const from = env.CONTACT_FROM || 'M1 AI STARTER <info@selektronika.pl>';

  return async function send(entry) {
    const { default: nodemailer } = await loadNodemailer();
    const transport = nodemailer.createTransport({
      host: 'smtp-relay.brevo.com',
      port: 587,
      secure: false,
      auth: { user: env.BREVO_SMTP_USER, pass: env.BREVO_SMTP_PASS },
    });
    await transport.sendMail({
      from,
      to,
      subject: `[M1 AI STARTER] ${entry.subject}`,
      text: `Imię i nazwisko: ${entry.name}\nE-mail: ${entry.email}\n\nWiadomość:\n${entry.message}`,
      replyTo: entry.email,
    });
  };
}

function resendMailer(apiKey, env, fetchImpl) {
  const to = env.CONTACT_TO || 'info@selektronika.pl';
  const from = env.CONTACT_FROM || 'M1 AI STARTER <onboarding@resend.dev>';
  return async function send(entry) {
    const response = await fetchImpl('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to,
        subject: `[M1 AI STARTER] ${entry.subject}`,
        text: `Imię i nazwisko: ${entry.name}\nE-mail: ${entry.email}\n\nWiadomość:\n${entry.message}`,
        reply_to: entry.email,
      }),
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) {
      throw new Error(`Mailer odpowiedział statusem ${response.status}`);
    }
  };
}

// Fabryka mailera: SMTP (Brevo) > API (Resend) > brak wysyłki (wiadomości tylko w pliku).
// Niezależnie od konfiguracji wiadomość jest najpierw zapisywana lokalnie.
export function createMailerFromEnv(env, deps = {}) {
  const loadNodemailer = deps.loadNodemailer || (() => import('nodemailer'));
  const fetchImpl = deps.fetch || fetch;

  if (env.BREVO_SMTP_USER && env.BREVO_SMTP_PASS) return brevoSmtpMailer(env, loadNodemailer);
  if (env.RESEND_API_KEY) return resendMailer(env.RESEND_API_KEY, env, fetchImpl);
  return null;
}

function envMailer() {
  return createMailerFromEnv(process.env);
}

function clientIpOf(req) {
  const forwarded = req.headers['x-forwarded-for'];
  const first = typeof forwarded === 'string' ? forwarded.split(',')[0].trim() : '';
  return first || req.socket.remoteAddress || 'nieznany';
}

function readJsonBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let settled = false;

    function fail(err) {
      if (settled) return;
      settled = true;
      reject(err);
    }

    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        // Nie niszczymy gniazda — handler musi jeszcze wysłać odpowiedź 413.
        fail(Object.assign(new Error('Payload too large'), { statusCode: 413 }));
        return;
      }
      if (!settled) chunks.push(chunk);
    });
    req.on('end', () => {
      if (settled) return;
      settled = true;
      const raw = Buffer.concat(chunks).toString('utf8');
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(Object.assign(new Error('Invalid JSON'), { statusCode: 400 }));
      }
    });
    req.on('error', fail);
  });
}

function validateContactPayload(payload) {
  const name = typeof payload.name === 'string' ? payload.name.trim() : '';
  const email = typeof payload.email === 'string' ? payload.email.trim() : '';
  const subject = typeof payload.subject === 'string' ? payload.subject.trim() : '';
  const message = typeof payload.message === 'string' ? payload.message.trim() : '';

  if (!name) return { error: 'Podaj swoje imię i nazwisko.' };
  if (!email || !EMAIL_PATTERN.test(email)) return { error: 'Podaj poprawny adres e-mail.' };
  if (!subject) return { error: 'Wpisz temat wiadomości.' };
  if (!message) return { error: 'Wpisz treść wiadomości.' };
  if (message.length > CONTACT_MESSAGE_MAX) return { error: 'Wiadomość jest za długa — maks. 5000 znaków.' };
  return { value: { name, email, subject, message } };
}

async function handleContactRequest(pathname, req, res, method, contactStore, mailer) {
  if (pathname !== '/api/contact') return false;

  if (method !== 'POST') {
    sendText(res, method, 405, 'Method Not Allowed\n', { Allow: 'POST' });
    return true;
  }

  let payload;
  try {
    payload = await readJsonBody(req, CONTACT_BODY_LIMIT);
  } catch (err) {
    sendJson(res, method, err.statusCode === 413 ? 413 : 400, {
      error: err.statusCode === 413 ? 'Wiadomość jest za duża.' : 'Nieprawidłowe dane formularza.',
    });
    return true;
  }

  const validation = validateContactPayload(payload);
  if (validation.error) {
    sendJson(res, method, 400, { error: validation.error });
    return true;
  }

  // Pole honeypot: wypełnione oznacza bota — odpowiadamy jak przy sukcesie, ale nic nie zapisujemy.
  const honeypot = typeof payload.company === 'string' ? payload.company.trim() : '';
  if (honeypot) {
    sendJson(res, method, 200, { ok: true, delivery: 'stored' });
    return true;
  }

  const ip = clientIpOf(req);
  if (contactStore.countRecent(ip, CONTACT_WINDOW_MS) >= CONTACT_MAX_PER_WINDOW) {
    sendJson(res, method, 429, {
      error: 'Zbyt wiele wiadomości z tego adresu. Spróbuj ponownie za kilka minut.',
    });
    return true;
  }

  const entry = contactStore.save({ ...validation.value, ip });

  let delivery = 'stored';
  if (mailer) {
    try {
      await mailer(entry);
      delivery = 'sent';
    } catch (err) {
      // E-mail nie wyszedł, ale wiadomość jest bezpiecznie zapisana na serwerze.
      console.error('[ai-pierwsza-misja-pc] Nie udało się wysłać e-maila z formularza:', err.message);
    }
  }

  sendJson(res, method, 200, { ok: true, delivery });
  return true;
}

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

  const contactStore = createContactStore(
    options.contactFilePath || process.env.CONTACT_FILE || DEFAULT_MESSAGES_PATH,
  );
  const mailer = options.mailer !== undefined ? options.mailer : envMailer();

  const server = http.createServer(async (req, res) => {
    const method = req.method || 'GET';

    let pathname = '/';
    try {
      pathname = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`).pathname;
    } catch {
      sendText(res, method, 400, 'Bad Request\n');
      return;
    }

    if (handleVisitRequest(pathname, req, res, method, visitCounter)) return;

    try {
      if (await handleContactRequest(pathname, req, res, method, contactStore, mailer)) return;
    } catch (err) {
      console.error('[ai-pierwsza-misja-pc] Failed to handle contact request:', err);
      sendJson(res, method, 500, { error: 'Nie udało się przyjąć wiadomości.' });
      return;
    }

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
