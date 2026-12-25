import crypto from 'node:crypto';
import { config, isValidLink } from './config.js';
import { getSettings, saveSettings, getStats, getLogs, kvGet, kvSet } from './store.js';
import * as ig from './instagram.js';
import { setNotifier } from './notify.js';

const API = () => `${config.telegramApiBase}/bot${config.telegramToken}`;

// Foydalanuvchi qaysi maydonni yozayotganini bazada saqlaymiz (serverless'da xotira saqlanmaydi)
const awaiting = {
  get: async (chatId) => (await kvGet(`awaiting:${chatId}`)) || null,
  set: (chatId, field) => kvSet(`awaiting:${chatId}`, field),
  delete: (chatId) => kvSet(`awaiting:${chatId}`, null),
};

/** Telegram webhook so'rovlarini tekshirish uchun maxfiy kalit (tokendan hosil qilinadi) */
export function telegramSecret() {
  return crypto.createHash('sha256').update('tg-webhook:' + config.telegramToken).digest('hex').slice(0, 48);
}

async function tg(method, payload = {}) {
  const res = await fetch(`${API()}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const json = await res.json().catch(() => ({}));
  if (!json.ok) {
    const desc = json.description || `HTTP ${res.status}`;
    if (!/message is not modified/.test(desc)) throw new Error(desc);
  }
  return json.result;
}

const esc = (s) => String(s ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
const cut = (s, n = 60) => (String(s).length > n ? String(s).slice(0, n) + '…' : String(s));

function summary(s) {
  return [
    '<b>Davrix DM Bot</b> — sozlamalar',
    '',
    `Holat: ${s.enabled ? '🟢 yoqilgan' : '🔴 o\'chiq'}`,
    `Keyword: <code>${esc(s.keywords.join(', '))}</code> (${s.matchMode === 'exact' ? 'aniq mos' : 'izoh ichida'})`,
    `Postlar: ${s.mediaMode === 'all' ? 'hammasi' : `tanlangan (${s.mediaIds.length} ta)`}`,
    `Usul: ${s.flow === 'two_step' ? '2 bosqich (tugma → havola)' : '1 bosqich (birdan havola)'}`,
    '',
    '<b>Izohga javoblar:</b>',
    ...(s.replies.length ? s.replies.map((r, i) => `${i + 1}. ${esc(cut(r))}`) : ["— yo'q (izohga javob yozilmaydi)"]),
    '',
    `<b>1-xabar:</b> ${esc(cut(s.openingText, 80))}`,
    `Tugma: [${esc(s.openingButton)}]`,
    `<b>Havola xabari:</b> ${esc(cut(s.linkText, 80))}`,
    `Tugma: [${esc(s.linkButton)}] → ${esc(s.link)}`,
    '',
    `Xabarnoma: ${s.notify ? '🔔 yoqilgan' : '🔕 o\'chiq'}`,
  ].join('\n');
}

function mainKeyboard(s) {
  return {
    inline_keyboard: [
      [
        { text: s.enabled ? "🔴 O'chirish" : '🟢 Yoqish', callback_data: 'toggle:enabled' },
        { text: s.notify ? "🔕 Xabarnomani o'chirish" : '🔔 Xabarnomani yoqish', callback_data: 'toggle:notify' },
      ],
      [
        { text: '🔑 Keyword', callback_data: 'edit:keywords' },
        { text: s.matchMode === 'exact' ? '🎯 Aniq mos' : '🎯 Izoh ichida', callback_data: 'toggle:matchMode' },
      ],
      [{ text: '💬 Izohga 3 ta javob', callback_data: 'edit:replies' }],
      [
        { text: '📩 1-xabar matni', callback_data: 'edit:openingText' },
        { text: '🔘 1-xabar tugmasi', callback_data: 'edit:openingButton' },
      ],
      [
        { text: '🔗 Havola', callback_data: 'edit:link' },
        { text: '📝 Havola matni', callback_data: 'edit:linkText' },
      ],
      [
        { text: '🔘 Havola tugmasi', callback_data: 'edit:linkButton' },
        { text: s.flow === 'two_step' ? '🔀 2 bosqich' : '🔀 1 bosqich', callback_data: 'toggle:flow' },
      ],
      [
        { text: '🖼 Postlar', callback_data: 'media' },
        { text: '📊 Statistika', callback_data: 'stats' },
      ],
      [
        { text: '🧾 Oxirgi voqealar', callback_data: 'logs' },
        { text: '🧪 Tekshirish', callback_data: 'check' },
      ],
    ],
  };
}

const PROMPTS = {
  keywords: 'Yangi keyword(lar)ni yozing. Bir nechta bo\'lsa vergul bilan: <code>+, link, kerak</code>',
  replies: 'Izohga 3 ta javobni yozing, <b>har birini yangi qatordan</b>. Navbat bilan ishlatiladi.\nJavob kerak bo\'lmasa: <code>-</code>',
  openingText: 'Direktdagi 1-xabar matnini yozing (640 belgigacha).',
  openingButton: '1-xabar tugmasi yozuvini yozing (20 belgigacha). Masalan: <code>Havolani olish</code>',
  link: 'Havolani yozing (https:// bilan). Masalan: <code>https://t.me/kanalingiz</code>',
  linkText: 'Havola bilan birga boradigan matnni yozing.',
  linkButton: 'Havola tugmasi yozuvini yozing (20 belgigacha). Masalan: <code>Kanalga o\'tish</code>',
};

async function showMenu(chatId, messageId) {
  const s = await getSettings();
  const payload = { chat_id: chatId, text: summary(s), parse_mode: 'HTML', reply_markup: mainKeyboard(s), disable_web_page_preview: true };
  if (messageId) return tg('editMessageText', { ...payload, message_id: messageId });
  return tg('sendMessage', payload);
}

async function showMedia(chatId, messageId) {
  const s = await getSettings();
  let text = '<b>Bot qaysi postlarda ishlasin?</b>\n';
  const rows = [
    [{ text: s.mediaMode === 'all' ? '✅ Barcha postlar' : '⬜ Barcha postlar', callback_data: 'mmode:all' }],
  ];
  try {
    const mediaCache = await ig.listMedia(10);
    text += "\nYoki pastdan aniq postlarni belgilang (oxirgi 10 ta). Belgilansa, faqat o'sha postlarda ishlaydi.";
    mediaCache.forEach((m, i) => {
      const on = s.mediaMode === 'selected' && s.mediaIds.includes(m.id);
      const label = cut((m.caption || m.media_type || 'post').replace(/\s+/g, ' '), 35);
      rows.push([{ text: `${on ? '✅' : '⬜'} ${i + 1}. ${label}`, callback_data: `m:${m.id}` }]);
    });
  } catch (e) {
    text += `\n❌ Postlarni olib bo'lmadi: ${esc(e.message)}`;
  }
  rows.push([{ text: '⬅️ Orqaga', callback_data: 'menu' }]);
  return tg('editMessageText', { chat_id: chatId, message_id: messageId, text, parse_mode: 'HTML', reply_markup: { inline_keyboard: rows } });
}

const back = { inline_keyboard: [[{ text: '⬅️ Orqaga', callback_data: 'menu' }]] };

async function onCallback(q) {
  const chatId = q.message.chat.id;
  const mid = q.message.message_id;
  const data = q.data || '';
  await tg('answerCallbackQuery', { callback_query_id: q.id }).catch(() => {});
  const s = await getSettings();

  if (data === 'menu') {
    await awaiting.delete(chatId);
    return showMenu(chatId, mid);
  }
  if (data.startsWith('toggle:')) {
    const f = data.slice(7);
    if (f === 'enabled' || f === 'notify') await saveSettings({ [f]: !s[f] });
    if (f === 'matchMode') await saveSettings({ matchMode: s.matchMode === 'exact' ? 'contains' : 'exact' });
    if (f === 'flow') await saveSettings({ flow: s.flow === 'two_step' ? 'one_step' : 'two_step' });
    return showMenu(chatId, mid);
  }
  if (data.startsWith('edit:')) {
    const f = data.slice(5);
    await awaiting.set(chatId, f);
    return tg('sendMessage', {
      chat_id: chatId,
      text: PROMPTS[f] + '\n\nBekor qilish: /cancel',
      parse_mode: 'HTML',
    });
  }
  if (data === 'media') return showMedia(chatId, mid);
  if (data === 'mmode:all') {
    await saveSettings({ mediaMode: 'all', mediaIds: [] });
    return showMedia(chatId, mid);
  }
  if (data.startsWith('m:')) {
    const id = data.slice(2);
    let ids = s.mediaMode === 'selected' ? [...s.mediaIds] : [];
    ids = ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id];
    await saveSettings(ids.length ? { mediaMode: 'selected', mediaIds: ids } : { mediaMode: 'all', mediaIds: [] });
    return showMedia(chatId, mid);
  }
  if (data === 'stats') {
    const st = await getStats();
    const text = [
      '<b>📊 Statistika</b>',
      `Keyword yozgan izohlar: ${st.comments || 0}`,
      `Izohga javoblar: ${st.replies || 0}`,
      `Direktga 1-xabar: ${st.dms || 0}`,
      `Havola yuborildi: ${st.links || 0}`,
      `Xatolar: ${st.errors || 0}`,
    ].join('\n');
    return tg('editMessageText', { chat_id: chatId, message_id: mid, text, parse_mode: 'HTML', reply_markup: back });
  }
  if (data === 'logs') {
    const logs = await getLogs(10);
    const lines = logs.length
      ? logs.map((l) => {
          const t = new Date(l.at).toLocaleString('uz-UZ', { timeZone: 'Asia/Tashkent' });
          const st = (l.steps || []).map((x) => `${x.ok ? '✅' : '❌'}${x.step}${x.error ? ` (${esc(cut(x.error, 50))})` : ''}`).join(', ');
          return `• ${esc(t)} ${esc(l.user || '')}: ${st}`;
        })
      : ["Hali voqea yo'q."];
    return tg('editMessageText', {
      chat_id: chatId,
      message_id: mid,
      text: '<b>🧾 Oxirgi voqealar</b>\n' + lines.join('\n'),
      parse_mode: 'HTML',
      reply_markup: back,
    });
  }
  if (data === 'check') {
    const lines = ['<b>🧪 Tekshirish</b>'];
    lines.push(`${config.igToken ? '✅' : '❌'} IG_TOKEN`);
    lines.push(`${config.verifyToken ? '✅' : '❌'} VERIFY_TOKEN`);
    lines.push(`${config.appSecret ? '✅' : '⚠️'} APP_SECRET${config.appSecret ? '' : " (ixtiyoriy, lekin tavsiya)"}`);
    lines.push(`${config.adminPassword ? '✅' : '⚠️'} ADMIN_PASSWORD (sayt paneli uchun)`);
    if (config.igToken) {
      try {
        const me = await ig.getMe();
        lines.push(`✅ Instagram akkaunt: @${esc(me.username)} (ID ${esc(me.user_id || me.id)})`);
        try {
          await ig.subscribeApp();
          lines.push('✅ Webhook obunasi (comments, messages)');
        } catch (e) {
          lines.push(`❌ Webhook obunasi: ${esc(e.message)}`);
        }
      } catch (e) {
        lines.push(`❌ Instagram token ishlamadi: ${esc(e.message)}`);
      }
    }
    lines.push(`${isValidLink(s.link) && s.link !== 'https://t.me/' ? '✅' : '⚠️'} Havola: ${esc(s.link)}`);
    return tg('editMessageText', { chat_id: chatId, message_id: mid, text: lines.join('\n'), parse_mode: 'HTML', reply_markup: back });
  }
}

async function onText(msg) {
  const chatId = msg.chat.id;
  const text = (msg.text || '').trim();

  if (text === '/start' || text === '/menu') {
    await awaiting.delete(chatId);
    return showMenu(chatId);
  }
  if (text === '/cancel') {
    await awaiting.delete(chatId);
    return tg('sendMessage', { chat_id: chatId, text: 'Bekor qilindi.' }).then(() => showMenu(chatId));
  }
  if (text === '/help') return tg('sendMessage', { chat_id: chatId, text: HELP, parse_mode: 'HTML', disable_web_page_preview: true });

  const field = await awaiting.get(chatId);
  if (!field) return tg('sendMessage', { chat_id: chatId, text: 'Menyu: /menu   Yordam: /help' });

  let patch;
  if (field === 'keywords') patch = { keywords: text.split(',') };
  else if (field === 'replies') patch = { replies: text === '-' ? [] : text.split('\n') };
  else if (field === 'link') {
    if (!isValidLink(text)) return tg('sendMessage', { chat_id: chatId, text: "Havola https:// bilan boshlanishi kerak. Qayta yozing yoki /cancel" });
    patch = { link: text };
  } else patch = { [field]: text };

  await awaiting.delete(chatId);
  await saveSettings(patch);
  await tg('sendMessage', { chat_id: chatId, text: '✅ Saqlandi' });
  return showMenu(chatId);
}

const HELP = `<b>Davrix DM Bot — yordam</b>

Kimdir Instagram postingizga keyword (masalan <code>+</code>) yozsa:
1) bot izohga 3 ta javobdan birini yozadi (navbat bilan);
2) direktga xabar yuboradi.

<b>2 bosqich</b> (ManyChat kabi): avval tugmali xabar, odam tugmani bosgach havola keladi.
<b>1 bosqich</b>: birdaniga havola tugmasi bilan xabar.

Buyruqlar: /menu, /cancel, /help

<b>Development rejimi:</b> Meta ilovasi "Development" rejimida bo'lsa, faqat ilovada roli bor akkauntlar (Tester) izohlari bilan ishlaydi. Hamma uchun ishlashi uchun ilovani Live qilish va App Review'dan o'tish kerak (README'da yozilgan).`;

export async function handleTelegramUpdate(u) {
  const from = u.message?.from || u.callback_query?.from;
  const chatId = u.message?.chat?.id || u.callback_query?.message?.chat?.id;
  if (!from || !chatId) return;

  if (!config.ownerTelegramId) {
    return tg('sendMessage', {
      chat_id: chatId,
      text: `Sizning Telegram ID: <code>${from.id}</code>\n\nShu raqamni Railway → Variables → <b>OWNER_TELEGRAM_ID</b> ga qo'ying. Keyin bot faqat sizga javob beradi.`,
      parse_mode: 'HTML',
    });
  }
  if (String(from.id) !== config.ownerTelegramId) {
    if (u.message) await tg('sendMessage', { chat_id: chatId, text: "Bu bot shaxsiy. Ruxsat yo'q." });
    return;
  }
  if (u.callback_query) return onCallback(u.callback_query);
  if (u.message?.text) return onText(u.message);
}

const COMMANDS = [
  { command: 'menu', description: 'Sozlamalar' },
  { command: 'help', description: 'Yordam' },
  { command: 'cancel', description: 'Bekor qilish' },
];

/** Egasiga xabarnoma yuborishni ulash (ikkala rejimda ham) */
export function initTelegramNotifier() {
  if (config.telegramToken && config.ownerTelegramId) {
    setNotifier((text) => tg('sendMessage', { chat_id: config.ownerTelegramId, text, disable_web_page_preview: true }));
  }
}

/** Webhook rejimi (Vercel): Telegram'ga bizning manzilni aytish */
export async function setTelegramWebhook(url) {
  if (!config.telegramToken) throw new Error("TELEGRAM_BOT_TOKEN qo'yilmagan");
  await tg('setWebhook', {
    url,
    secret_token: telegramSecret(),
    allowed_updates: ['message', 'callback_query'],
    drop_pending_updates: true,
  });
  await tg('setMyCommands', { commands: COMMANDS });
  const me = await tg('getMe');
  return { username: me.username, url };
}

/** Polling rejimi (Railway / lokal) */
export function startTelegram() {
  if (!config.telegramToken) {
    console.warn("[telegram] TELEGRAM_BOT_TOKEN yo'q, Telegram bot ishga tushmadi");
    return;
  }
  let offset = 0;
  const loop = async () => {
    try {
      await tg('deleteWebhook', { drop_pending_updates: false });
      await tg('setMyCommands', { commands: COMMANDS });
      const me = await tg('getMe');
      console.log(`[telegram] @${me.username} ishga tushdi (polling)`);
    } catch (e) {
      console.error('[telegram] boshlashda xato:', e.message);
    }
    for (;;) {
      try {
        const updates = await tg('getUpdates', { offset, timeout: 30, allowed_updates: ['message', 'callback_query'] });
        for (const u of updates || []) {
          offset = u.update_id + 1;
          handleTelegramUpdate(u).catch((e) => console.error('[telegram] update xatosi:', e.message));
        }
      } catch (e) {
        console.error('[telegram] polling xatosi:', e.message);
        await new Promise((r) => setTimeout(r, 5000));
      }
    }
  };
  loop();
}
