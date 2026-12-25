// Railway / lokal: doimiy server + Telegram polling
import { config } from './config.js';
import { initStore } from './store.js';
import { createApp } from './app.js';
import { startTelegram } from './telegram.js';
import * as ig from './instagram.js';

async function main() {
  await initStore();
  const app = createApp();
  app.listen(config.port, () => {
    console.log(`[server] ${config.port}-portda ishlayapti`);
    const miss = ['IG_TOKEN', 'VERIFY_TOKEN', 'ADMIN_PASSWORD', 'TELEGRAM_BOT_TOKEN'].filter((k) => !process.env[k]);
    if (miss.length) console.warn("[server] qo'yilmagan o'zgaruvchilar:", miss.join(', '));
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
