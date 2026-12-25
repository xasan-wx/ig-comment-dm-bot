import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config, isValidLink } from './config.js';
import { initStore, getSettings, saveSettings, getLogs, getStats, storeName } from './store.js';
import { handleVerify, handleEvent } from './webhook.js';
import { checkPassword, setSessionCookie, clearSessionCookie, requireAuth, isLoggedIn } from './auth.js';
import * as ig from './instagram.js';
import { handleTelegramUpdate, telegramSecret, setTelegramWebhook, initTelegramNotifier } from './telegram.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(__dirname, '..', 'public');

// Login urinishlarini cheklash (oddiy, xotirada)
const attempts = new Map();
function tooManyAttempts(ip) {
  const now = Date.now();
  const a = (attempts.get(ip) || []).filter((t) => now - t < 15 * 60 * 1000);
  attempts.set(ip, a);
  return a.length >= 10;
}

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

export function createApp() {
  initTelegramNotifier();
  const app = express();
  app.set('trust proxy', 1);
  app.use(
    express.json({
      limit: '1mb',
      verify: (req, _res, buf) => {
        req.rawBody = buf;
      },
    }),
  );

  app.get('/health', (_req, res) => res.json({ ok: true }));
  app.get(['/privacy', '/privacy.html'], (_req, res) => res.sendFile(path.join(publicDir, 'privacy.html')));

  // Har bir so'rovdan oldin saqlash joyi tayyor bo'lsin (serverless'da sovuq start uchun)
  app.use(wrap(async (_req, _res, next) => {
    await initStore();
    next();
  }));

  // ---- Meta webhook ---- (/webhook va /api/webhook ikkalasi ham ishlaydi)
  app.get(['/webhook', '/api/webhook'], handleVerify);
  app.post(['/webhook', '/api/webhook'], wrap(handleEvent));

  // ---- Telegram webhook (Vercel rejimi) ----
  app.post('/api/telegram', wrap(async (req, res) => {
    if (!config.telegramToken || req.get('x-telegram-bot-api-secret-token') !== telegramSecret()) {
      return res.sendStatus(401);
    }
    try {
      await handleTelegramUpdate(req.body || {});
    } catch (e) {
      console.error('[telegram] update xatosi:', e.message);
    }
    res.sendStatus(200);
  }));

  // ---- Panel API ----
  app.post('/api/login', (req, res) => {
    const ip = req.ip;
    if (!config.adminPassword) return res.status(500).json({ error: "ADMIN_PASSWORD qo'yilmagan" });
    if (tooManyAttempts(ip)) return res.status(429).json({ error: "Ko'p urinish. 15 daqiqadan keyin qayta urining" });
    if (!checkPassword(req.body?.password)) {
      attempts.get(ip).push(Date.now());
      return res.status(401).json({ error: "Parol noto'g'ri" });
    }
    setSessionCookie(res, req);
    res.json({ ok: true });
  });
  app.post('/api/logout', (_req, res) => {
    clearSessionCookie(res);
    res.json({ ok: true });
  });
  app.get('/api/me', (req, res) => res.json({ loggedIn: isLoggedIn(req) }));

  app.get('/api/settings', requireAuth, wrap(async (_req, res) => res.json(await getSettings())));
  app.put('/api/settings', requireAuth, wrap(async (req, res) => {
    const body = req.body || {};
    if (body.link && !isValidLink(body.link)) return res.status(400).json({ error: 'Havola https:// bilan boshlanishi kerak' });
    res.json(await saveSettings(body));
  }));

  app.get('/api/status', requireAuth, wrap(async (_req, res) => {
    const status = {
      igToken: Boolean(config.igToken),
      verifyToken: Boolean(config.verifyToken),
      appSecret: Boolean(config.appSecret),
      telegram: Boolean(config.telegramToken),
      owner: Boolean(config.ownerTelegramId),
      serverless: config.isServerless,
      database: Boolean(config.databaseUrl),
      store: storeName(),
      account: null,
      accountError: null,
      stats: await getStats(),
    };
    if (config.igToken) {
      try {
        status.account = await ig.getMe();
      } catch (e) {
        status.accountError = e.message;
      }
    }
    res.json(status);
  }));

  // Bir tugma bilan ulash: Instagram webhook obunasi + (Vercel'da) Telegram webhook
  app.post('/api/setup', requireAuth, wrap(async (req, res) => {
    const result = { instagram: null, telegram: null };
    try {
      await ig.subscribeApp();
      result.instagram = { ok: true };
    } catch (e) {
      result.instagram = { ok: false, error: e.message };
    }
    // Railway/lokal'da Telegram polling ishlatadi, webhook qo'yilsa polling buziladi
    if (config.telegramToken && config.isServerless) {
      try {
        const url = `https://${req.get('host')}/api/telegram`;
        result.telegram = { ok: true, ...(await setTelegramWebhook(url)) };
      } catch (e) {
        result.telegram = { ok: false, error: e.message };
      }
    }
    res.json(result);
  }));

  app.get('/api/media', requireAuth, wrap(async (_req, res) => {
    try {
      res.json(await ig.listMedia(30));
    } catch (e) {
      res.status(502).json({ error: e.message });
    }
  }));

  app.get('/api/logs', requireAuth, wrap(async (_req, res) => res.json(await getLogs(50))));

  // ---- Panel sahifasi ----
  app.use(express.static(publicDir));

  app.use((err, _req, res, _next) => {
    console.error('[server] xato:', err);
    res.status(500).json({ error: err.message || 'Server xatosi' });
  });

  return app;
}
