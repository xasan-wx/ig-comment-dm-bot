import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config, isValidLink } from './config.js';
import { initStore, getSettings, saveSettings, getLogs, getStats } from './store.js';
import { handleVerify, handleEvent } from './webhook.js';
import { checkPassword, setSessionCookie, clearSessionCookie, requireAuth, isLoggedIn } from './auth.js';
import * as ig from './instagram.js';
import { startTelegram } from './telegram.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Login urinishlarini cheklash (oddiy, xotirada)
const attempts = new Map();
function tooManyAttempts(ip) {
  const now = Date.now();
  const a = (attempts.get(ip) || []).filter((t) => now - t < 15 * 60 * 1000);
  attempts.set(ip, a);
  return a.length >= 10;
}

async function main() {
  await initStore();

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
  app.get('/privacy', (_req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'privacy.html')));

  // ---- Meta webhook ----
  app.get('/webhook', handleVerify);
  app.post('/webhook', handleEvent);

  // ---- Panel API ----
  app.post('/api/login', (req, res) => {
    const ip = req.ip;
    if (!config.adminPassword) return res.status(500).json({ error: "ADMIN_PASSWORD Railway'da qo'yilmagan" });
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

  app.get('/api/settings', requireAuth, async (_req, res) => res.json(await getSettings()));
  app.put('/api/settings', requireAuth, async (req, res) => {
    const body = req.body || {};
    if (body.link && !isValidLink(body.link)) return res.status(400).json({ error: "Havola https:// bilan boshlanishi kerak" });
    res.json(await saveSettings(body));
  });

  app.get('/api/status', requireAuth, async (_req, res) => {
    const status = {
      igToken: Boolean(config.igToken),
      verifyToken: Boolean(config.verifyToken),
      appSecret: Boolean(config.appSecret),
      telegram: Boolean(config.telegramToken),
      owner: Boolean(config.ownerTelegramId),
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
  });

  app.get('/api/media', requireAuth, async (_req, res) => {
    try {
      res.json(await ig.listMedia(30));
    } catch (e) {
      res.status(502).json({ error: e.message });
    }
  });

  app.get('/api/logs', requireAuth, async (_req, res) => res.json(await getLogs(50)));

  // ---- Panel sahifasi ----
  app.use(express.static(path.join(__dirname, '..', 'public')));

  app.listen(config.port, () => {
    console.log(`[server] ${config.port}-portda ishlayapti`);
    const miss = ['IG_TOKEN', 'VERIFY_TOKEN', 'ADMIN_PASSWORD', 'TELEGRAM_BOT_TOKEN'].filter((k) => !process.env[k]);
    if (miss.length) console.warn('[server] qo\'yilmagan o\'zgaruvchilar:', miss.join(', '));
  });

  startTelegram();

  // Instagram akkauntni webhook'larga obuna qilish (Meta talab qiladi)
  if (config.igToken) {
    ig.subscribeApp()
      .then(() => console.log('[instagram] webhook obunasi yoqildi (comments, messages, messaging_postbacks)'))
      .catch((e) => console.warn('[instagram] obuna xatosi:', e.message));
  }
}

main().catch((e) => {
  console.error('Ishga tushmadi:', e);
  process.exit(1);
});
