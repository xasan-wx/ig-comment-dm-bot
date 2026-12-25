const env = process.env;

export const config = {
  port: Number(env.PORT) || 3000,
  igToken: (env.IG_TOKEN || '').trim(),
  verifyToken: (env.VERIFY_TOKEN || '').trim(),
  appSecret: (env.APP_SECRET || '').trim(),
  igApiVersion: (env.IG_API_VERSION || 'v24.0').trim(),
  telegramToken: (env.TELEGRAM_BOT_TOKEN || '').trim(),
  ownerTelegramId: (env.OWNER_TELEGRAM_ID || '').trim(),
  adminPassword: (env.ADMIN_PASSWORD || '').trim(),
  databaseUrl: (env.DATABASE_URL || '').trim(),
  dataDir: (env.DATA_DIR || (env.VERCEL ? '/tmp/data' : './data')).trim(),
  // Vercel'da doimiy jarayon yo'q: Telegram webhook rejimida ishlaydi
  isServerless: Boolean(env.VERCEL),
  telegramApiBase: (env.TELEGRAM_API_BASE || 'https://api.telegram.org').trim(),
};

export const DEFAULT_SETTINGS = {
  enabled: true,
  keywords: ['+'],
  // exact: izoh faqat keyword'dan iborat bo'lsa; contains: izoh ichida keyword bo'lsa
  matchMode: 'exact',
  replies: [
    'Direktingizni tekshiring 📩',
    'Yubordim, direktga qarang ✅',
    'Havolani direktga tashladim 🔥',
  ],
  // two_step: avval tugmali xabar, tugma bosilgach havola (ManyChat kabi)
  // one_step: birdaniga havolali tugma bilan xabar
  flow: 'two_step',
  openingText: 'Salom! Izohingiz uchun rahmat 🙌 Havolani olish uchun pastdagi tugmani bosing 👇',
  openingButton: 'Havolani olish',
  linkText: 'Mana havola 👇',
  linkButton: "Kanalga o'tish",
  link: 'https://t.me/',
  // all: barcha postlar; selected: faqat mediaIds dagi postlar
  mediaMode: 'all',
  mediaIds: [],
  notify: true,
};

export function normalizeSettings(input = {}) {
  const s = { ...DEFAULT_SETTINGS, ...input };
  const str = (v, d) => (typeof v === 'string' ? v : d);
  s.enabled = Boolean(s.enabled);
  s.notify = Boolean(s.notify);
  s.keywords = (Array.isArray(s.keywords) ? s.keywords : String(s.keywords || '').split(','))
    .map((k) => String(k).trim())
    .filter(Boolean)
    .slice(0, 20);
  if (!s.keywords.length) s.keywords = [...DEFAULT_SETTINGS.keywords];
  s.matchMode = s.matchMode === 'contains' ? 'contains' : 'exact';
  s.replies = (Array.isArray(s.replies) ? s.replies : [])
    .map((r) => String(r).trim())
    .filter(Boolean)
    .slice(0, 3);
  s.flow = s.flow === 'one_step' ? 'one_step' : 'two_step';
  s.openingText = str(s.openingText, DEFAULT_SETTINGS.openingText).slice(0, 640);
  s.openingButton = str(s.openingButton, DEFAULT_SETTINGS.openingButton).slice(0, 20) || DEFAULT_SETTINGS.openingButton;
  s.linkText = str(s.linkText, DEFAULT_SETTINGS.linkText).slice(0, 640);
  s.linkButton = str(s.linkButton, DEFAULT_SETTINGS.linkButton).slice(0, 20) || DEFAULT_SETTINGS.linkButton;
  s.link = str(s.link, '').trim();
  s.mediaMode = s.mediaMode === 'selected' ? 'selected' : 'all';
  s.mediaIds = (Array.isArray(s.mediaIds) ? s.mediaIds : [])
    .map((m) => String(m).trim())
    .filter(Boolean)
    .slice(0, 100);
  return s;
}

export function isValidLink(link) {
  try {
    const u = new URL(link);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}
