import { config } from './config.js';

const base = () => `${process.env.IG_API_BASE || 'https://graph.instagram.com'}/${config.igApiVersion}`;

async function call(method, pathname, { body, query } = {}) {
  if (!config.igToken) throw new Error('IG_TOKEN qo\'yilmagan');
  const url = new URL(base() + pathname);
  for (const [k, v] of Object.entries(query || {})) url.searchParams.set(k, v);
  const res = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${config.igToken}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text };
  }
  if (!res.ok || json.error) {
    const msg = json.error?.message || `HTTP ${res.status}`;
    const err = new Error(msg);
    err.details = json.error || json;
    throw err;
  }
  return json;
}

/** Akkaunt haqida (token ishlayaptimi tekshirish uchun) */
export const getMe = () => call('GET', '/me', { query: { fields: 'user_id,username,name' } });

/** Oxirgi postlar ro'yxati */
export async function listMedia(limit = 24) {
  const r = await call('GET', '/me/media', {
    query: {
      fields: 'id,caption,media_type,media_product_type,thumbnail_url,media_url,permalink,timestamp',
      limit: String(limit),
    },
  });
  return r.data || [];
}

/** Izohga ochiq javob */
export const replyToComment = (commentId, message) =>
  call('POST', `/${commentId}/replies`, { body: { message } });

/** Izoh yozgan odamga direktga (private reply) matn yuborish */
export const privateReplyText = (commentId, text) =>
  call('POST', '/me/messages', { body: { recipient: { comment_id: commentId }, message: { text } } });

function buttonTemplate(text, buttons) {
  return {
    attachment: {
      type: 'template',
      payload: { template_type: 'button', text, buttons },
    },
  };
}

/** Izoh yozgan odamga direktga tugmali xabar */
export const privateReplyButtons = (commentId, text, buttons) =>
  call('POST', '/me/messages', {
    body: { recipient: { comment_id: commentId }, message: buttonTemplate(text, buttons) },
  });

/** Oddiy DM (foydalanuvchi IGSID bo'yicha, 24 soatlik oyna ichida) */
export const sendText = (igsid, text) =>
  call('POST', '/me/messages', { body: { recipient: { id: igsid }, message: { text } } });

export const sendButtons = (igsid, text, buttons) =>
  call('POST', '/me/messages', { body: { recipient: { id: igsid }, message: buttonTemplate(text, buttons) } });

/** Akkauntni ilova webhook'lariga obuna qilish (comments, messages, postback) */
export const subscribeApp = (fields = 'comments,messages,messaging_postbacks') =>
  call('POST', '/me/subscribed_apps', { query: { subscribed_fields: fields } });
