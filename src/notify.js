// Telegram'ga xabar yuborish uchun kichik ko'prik (sikl importdan qochish uchun)
let sender = null;
export function setNotifier(fn) {
  sender = fn;
}
export async function notifyOwner(text) {
  if (!sender) return;
  try {
    await sender(text);
  } catch (e) {
    console.error('[notify]', e.message);
  }
}
