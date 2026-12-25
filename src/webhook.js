import crypto from 'node:crypto';
import { config, isValidLink } from './config.js';
import * as ig from './instagram.js';
import { getSettings, markProcessed, addLog, bumpStat, setPending, takePending, nextCounter } from './store.js';
import { notifyOwner } from './notify.js';

export const LINK_PAYLOAD = 'SEND_LINK';

async function nextReply(replies) {
  if (!replies.length) return null;
  const i = await nextCounter('replyIndex');
  return replies[i % replies.length];
}

export function matchesKeyword(text, settings) {
  const t = String(text || '').trim().toLowerCase();
  if (!t) return false;
  return settings.keywords.some((k) => {
    const kw = k.trim().toLowerCase();
    if (!kw) return false;
    return settings.matchMode === 'contains' ? t.includes(kw) : t === kw;
  });
}

/** Meta webhook imzosini tekshirish (APP_SECRET qo'yilgan bo'lsa) */
export function verifySignature(req) {
  if (!config.appSecret) return true;
  const header = req.get('x-hub-signature-256') || '';
  if (!header.startsWith('sha256=') || !req.rawBody) return false;
  const expected = 'sha256=' + crypto.createHmac('sha256', config.appSecret).update(req.rawBody).digest('hex');
  const a = Buffer.from(header);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** GET /webhook — Meta tasdiqlash */
export function handleVerify(req, res) {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];
  if (mode === 'subscribe' && config.verifyToken && token === config.verifyToken) {
    console.log('[webhook] Meta tasdiqladi');
    return res.status(200).send(String(challenge));
  }
  console.warn('[webhook] tasdiqlash rad etildi (VERIFY_TOKEN mos emas)');
  return res.sendStatus(403);
}

/** POST /webhook
 * Serverless (Vercel) muhitda javob qaytgach funksiya to'xtatiladi,
 * shuning uchun avval ishlov beramiz, keyin 200 qaytaramiz. */
export async function handleEvent(req, res) {
  if (!verifySignature(req)) {
    console.warn("[webhook] imzo noto'g'ri, rad etildi");
    return res.sendStatus(401);
  }
  const body = req.body || {};
  const jobs = [];
  if (body.object === 'instagram') {
    for (const entry of body.entry || []) {
      const ownerId = String(entry.id || '');
      for (const change of entry.changes || []) {
        if (change.field === 'comments' || change.field === 'live_comments') {
          jobs.push(processComment(change.value || {}, ownerId).catch((e) => console.error('[comment]', e)));
        }
      }
      for (const m of entry.messaging || []) {
        jobs.push(processMessaging(m, ownerId).catch((e) => console.error('[messaging]', e)));
      }
    }
  }
  await Promise.all(jobs);
  res.sendStatus(200);
}

async function processComment(value, ownerId) {
  const commentId = String(value.id || value.comment_id || '');
  const text = value.text || '';
  const from = value.from || {};
  const mediaId = String(value.media?.id || '');
  if (!commentId) return;

  // O'z izohlarimiz (bot javoblari) — e'tibor bermaymiz
  if (from.id && ownerId && String(from.id) === ownerId) return;
  // Javob-izohlarga (thread ichidagi) emas, faqat asosiy izohlarga
  if (value.parent_id) return;

  const settings = await getSettings();
  if (!settings.enabled) return;
  if (settings.mediaMode === 'selected' && !settings.mediaIds.includes(mediaId)) return;
  if (!matchesKeyword(text, settings)) return;
  if (!(await markProcessed(commentId))) return; // takroriy webhook

  await bumpStat('comments');
  const who = from.username ? '@' + from.username : from.id || "noma'lum";
  const log = { type: 'comment', commentId, mediaId, user: who, text, steps: [] };

  // 1) Izohga ochiq javob
  const reply = await nextReply(settings.replies);
  if (reply) {
    try {
      await ig.replyToComment(commentId, reply);
      await bumpStat('replies');
      log.steps.push({ ok: true, step: 'izohga javob', reply });
    } catch (e) {
      await bumpStat('errors');
      log.steps.push({ ok: false, step: 'izohga javob', error: e.message });
    }
  }

  // 2) Direktga xabar (private reply)
  let dmOk = false;
  try {
    const r = await sendFirstDm(commentId, settings);
    dmOk = true;
    await bumpStat('dms');
    log.steps.push({ ok: true, step: 'direkt', mode: r.mode });
    if (r.mode === 'two_step' && r.recipientId) {
      await setPending(String(r.recipientId), { user: who, commentId });
    }
  } catch (e) {
    await bumpStat('errors');
    log.steps.push({ ok: false, step: 'direkt', error: e.message });
  }

  await addLog(log);
  console.log('[comment]', who, JSON.stringify(log.steps));

  if (settings.notify) {
    const lines = [`💬 ${who} izoh yozdi: "${text.slice(0, 100)}"`];
    for (const s of log.steps) lines.push(`${s.ok ? '✅' : '❌'} ${s.step}${s.error ? ': ' + s.error : ''}`);
    if (!dmOk) lines.push("ℹ️ Direkt ketmagan bo'lsa, /help dagi \"Development rejimi\" bandini o'qing.");
    await notifyOwner(lines.join('\n'));
  }
}

async function sendFirstDm(commentId, s) {
  const linkOk = isValidLink(s.link);
  if (s.flow === 'two_step') {
    try {
      const r = await ig.privateReplyButtons(commentId, s.openingText, [
        { type: 'postback', title: s.openingButton, payload: LINK_PAYLOAD },
      ]);
      return { mode: 'two_step', recipientId: r.recipient_id };
    } catch (e) {
      console.warn('[dm] tugmali xabar ketmadi, oddiy matnga o\'tamiz:', e.message);
    }
  } else if (linkOk) {
    try {
      const r = await ig.privateReplyButtons(commentId, s.linkText || s.openingText, [
        { type: 'web_url', title: s.linkButton, url: s.link },
      ]);
      return { mode: 'one_step', recipientId: r.recipient_id };
    } catch (e) {
      console.warn('[dm] tugmali xabar ketmadi, oddiy matnga o\'tamiz:', e.message);
    }
  }
  // Zaxira: oddiy matn + havola
  const text = [s.flow === 'two_step' ? s.openingText : s.linkText, linkOk ? s.link : '']
    .filter(Boolean)
    .join('\n\n');
  const r = await ig.privateReplyText(commentId, text);
  return { mode: 'text', recipientId: r.recipient_id };
}

async function sendLink(igsid, s) {
  if (isValidLink(s.link)) {
    try {
      return await ig.sendButtons(igsid, s.linkText, [{ type: 'web_url', title: s.linkButton, url: s.link }]);
    } catch (e) {
      console.warn('[dm] havola tugmasi ketmadi, matn bilan yuboramiz:', e.message);
    }
  }
  return ig.sendText(igsid, [s.linkText, s.link].filter(Boolean).join('\n'));
}

async function processMessaging(m, ownerId) {
  const senderId = String(m.sender?.id || '');
  if (!senderId || senderId === ownerId) return;
  if (m.message?.is_echo) return;

  const isLinkPostback = m.postback?.payload === LINK_PAYLOAD;
  // Tugma bosilmasa ham, tugmali xabar olgan odam nimadir yozsa — havolani beramiz
  const pending = await takePending(senderId);
  if (!isLinkPostback && !pending) return;

  const settings = await getSettings();
  const who = pending?.user || senderId;
  try {
    await sendLink(senderId, settings);
    await bumpStat('links');
    await addLog({ type: 'link', user: who, steps: [{ ok: true, step: 'havola yuborildi' }] });
    if (settings.notify) await notifyOwner(`🔗 ${who} ga havola yuborildi`);
  } catch (e) {
    await bumpStat('errors');
    await addLog({ type: 'link', user: who, steps: [{ ok: false, step: 'havola', error: e.message }] });
    if (settings.notify) await notifyOwner(`❌ ${who} ga havola ketmadi: ${e.message}`);
  }
}
