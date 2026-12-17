import test from 'node:test';
import assert from 'node:assert/strict';
import { createMailerFromEnv } from '../server.mjs';

const ENTRY = {
  name: 'Jan Kowalski',
  email: 'jan@example.com',
  subject: 'Konsultacja',
  message: 'Chcę nauczyć się podstaw AI.',
};

function makeFakeNodemailer(record) {
  return {
    default: {
      createTransport(options) {
        record.transport = options;
        return {
          sendMail(message) {
            record.message = message;
            return Promise.resolve({ messageId: 'fake-message-id' });
          },
        };
      },
    },
  };
}

function smtpEnv(overrides = {}) {
  return {
    BREVO_SMTP_USER: 'c91dfa001@smtp-brevo.com',
    BREVO_SMTP_PASS: 'test-haslo-smtp',
    ...overrides,
  };
}

test('brak danych wysyłki — createMailerFromEnv zwraca null', () => {
  assert.equal(createMailerFromEnv({}, { loadNodemailer: async () => makeFakeNodemailer({}) }), null);
});

test('dane SMTP (Brevo) — mailer wysyła przez smtp-relay.brevo.com:587', async () => {
  const record = {};
  const mailer = createMailerFromEnv(smtpEnv(), { loadNodemailer: async () => makeFakeNodemailer(record) });

  const result = await mailer(ENTRY);

  assert.deepEqual(record.transport, {
    host: 'smtp-relay.brevo.com',
    port: 587,
    secure: false,
    auth: { user: 'c91dfa001@smtp-brevo.com', pass: 'test-haslo-smtp' },
  });
  assert.equal(record.message.to, 'info@selektronika.pl');
  assert.equal(record.message.replyTo, 'jan@example.com');
  assert.equal(record.message.subject, '[M1 AI STARTER] Konsultacja');
  assert.match(record.message.text, /Jan Kowalski/);
  assert.match(record.message.text, /jan@example\.com/);
  assert.match(record.message.text, /Chcę nauczyć się podstaw AI\./);
  assert.equal(result, undefined);
});

test('CONTACT_FROM i CONTACT_TO nadpisują domyślne adresy SMTP', async () => {
  const record = {};
  const mailer = createMailerFromEnv(
    smtpEnv({ CONTACT_FROM: 'M1 AI STARTER <ai@selektronika.pl>', CONTACT_TO: 'kontakt@selektronika.pl' }),
    { loadNodemailer: async () => makeFakeNodemailer(record) }
  );

  await mailer(ENTRY);

  assert.equal(record.message.from, 'M1 AI STARTER <ai@selektronika.pl>');
  assert.equal(record.message.to, 'kontakt@selektronika.pl');
});

test('domyślny nadawca SMTP zawiera nazwę kursu i adres info@selektronika.pl', async () => {
  const record = {};
  const mailer = createMailerFromEnv(smtpEnv(), { loadNodemailer: async () => makeFakeNodemailer(record) });

  await mailer(ENTRY);

  assert.equal(record.message.from, 'M1 AI STARTER <info@selektronika.pl>');
});

test('błąd wysyłki SMTP propaguje się, żeby serwer zapisał wiadomość jako stored', async () => {
  const failingNodemailer = {
    default: {
      createTransport() {
        return { sendMail: () => Promise.reject(new Error('SMTP 535 auth failed')) };
      },
    },
  };
  const mailer = createMailerFromEnv(smtpEnv(), { loadNodemailer: async () => failingNodemailer });

  await assert.rejects(() => mailer(ENTRY), /SMTP 535 auth failed/);
});

test('RESEND_API_KEY — mailer wysyła przez API Resend', async () => {
  const calls = [];
  const mailer = createMailerFromEnv(
    { RESEND_API_KEY: 're_test123' },
    {
      fetch: (url, init) => {
        calls.push({ url, init });
        return Promise.resolve({ ok: true });
      },
    }
  );

  await mailer(ENTRY);

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.resend.com/emails');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer re_test123');
  const payload = JSON.parse(calls[0].init.body);
  assert.equal(payload.to, 'info@selektronika.pl');
  assert.equal(payload.reply_to, 'jan@example.com');
  assert.equal(payload.subject, '[M1 AI STARTER] Konsultacja');
  assert.match(payload.text, /Chcę nauczyć się podstaw AI\./);
});

test('SMTP ma priorytet niż Resend, gdy skonfigurowano obie drogi', async () => {
  const record = {};
  const mailer = createMailerFromEnv(
    smtpEnv({ RESEND_API_KEY: 're_test123' }),
    { loadNodemailer: async () => makeFakeNodemailer(record) }
  );

  await mailer(ENTRY);

  assert.ok(record.transport, 'powinien użyć SMTP, nie Resend');
  assert.equal(record.transport.auth.user, 'c91dfa001@smtp-brevo.com');
});