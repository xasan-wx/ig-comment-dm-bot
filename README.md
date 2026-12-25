# Davrix DM Bot — Instagram izohga DM bot

ManyChat'dagi "comment to DM" avtomatikasining o'zingizniki. Kimdir Instagram postingiz yoki reelsingizga keyword (masalan `+`) yozsa:

1. bot izohga 3 ta javobdan birini yozadi (navbat bilan);
2. izoh yozgan odamga direktga tugmali xabar yuboradi;
3. odam tugmani bosgach, havola (masalan Telegram kanal) tugmasi bilan xabar keladi.

Vercel'da ham, Railway'da ham ishlaydi. Sozlamalarni 2 joydan o'zgartirasiz:
- **Sayt paneli** — ManyChat kabi: chapda sozlamalar, o'ngda telefonda qanday ko'rinishi.
- **Telegram bot (Davrix DM Bot)** — `/menu` orqali keyword, javoblar, matnlar, havola, postlar, yoqish/o'chirish. Har bir DM haqida sizga xabar keladi.

Telegram faqat boshqaruv uchun, Instagram foydalanuvchilariga Telegram'dan hech narsa bormaydi.

---

## Tuzilishi

| Fayl | Vazifasi |
|---|---|
| `api/index.js` | Vercel funksiyasi (hamma `/api/*` va `/webhook` shu yerga keladi) |
| `src/app.js` | Express ilova: `/webhook`, `/api/telegram`, `/privacy`, panel API |
| `src/index.js` | Railway / lokal uchun doimiy server + Telegram polling |
| `src/webhook.js` | Instagram izoh va postback'larni qayta ishlash |
| `src/instagram.js` | Instagram Graph API (graph.instagram.com) chaqiruvlari |
| `src/telegram.js` | Telegram boshqaruv boti (Vercel'da webhook, Railway'da polling) |
| `src/store.js` | Saqlash: PostgreSQL (`DATABASE_URL`) yoki JSON fayl |
| `public/` | Sayt paneli va maxfiylik sahifasi |

---

## 1. Vercel'ga qo'yish (asosiy usul)

Vercel'da doimiy ishlaydigan jarayon yo'q, shuning uchun Telegram bot **webhook** rejimida ishlaydi va sozlamalar **Neon Postgres**'da saqlanadi (bepul).

1. **Repo'ni Vercel ko'radigan qiling.** Vercel boshqa GitHub akkauntiga ulangan bo'lsa, repo'ni public qiling: GitHub → repo → **Settings** → **Danger Zone** → **Change visibility** → **Make public** (kodda token yo'q).
2. [vercel.com/new](https://vercel.com/new) → **Import Git Repository**. Ro'yxatda bo'lmasa, **Import Third-Party Git Repository** ga `https://github.com/xasan-wx/ig-comment-dm-bot` ni qo'ying.
   - Framework Preset: **Other**. Build sozlamalariga tegmang, `vercel.json` hammasini aytadi.
3. **Environment Variables** (deploy'dan oldin yoki keyin Settings → Environment Variables):

| O'zgaruvchi | Qayerdan olinadi |
|---|---|
| `IG_TOKEN` | Meta → ilovangiz → Instagram → **API setup with Instagram login** → Generate token |
| `VERIFY_TOKEN` | O'zingiz o'ylab topgan istalgan so'z (masalan `davrix_2026_xyz`) |
| `APP_SECRET` | Meta → Instagram → API setup → **Instagram app secret** (ixtiyoriy, lekin tavsiya) |
| `TELEGRAM_BOT_TOKEN` | @BotFather bergan token |
| `OWNER_TELEGRAM_ID` | Sizning Telegram ID'ingiz (bilmasangiz keyinroq qo'yasiz, pastga qarang) |
| `ADMIN_PASSWORD` | Sayt paneliga kirish paroli |

4. **Deploy** bosing. Tugagach sizga `https://xxxx.vercel.app` manzil beriladi.
5. **Neon Postgres ulang:** loyiha → **Storage** → **Create Database** → **Neon** (Marketplace) → loyihangizga ulang. U `DATABASE_URL` ni o'zi qo'shadi. Busiz sozlamalar saqlanib qolmaydi.
6. **Redeploy qiling:** Deployments → oxirgi deploy → **⋯** → **Redeploy**. Vercel'da o'zgaruvchi qo'shilgandan keyin har safar Redeploy kerak.
7. `https://xxxx.vercel.app` ni oching, `ADMIN_PASSWORD` bilan kiring va yuqoridagi **🔌 Ulash** tugmasini bosing. Bu:
   - Instagram akkauntingizni webhook'larga obuna qiladi;
   - Telegram botga `https://xxxx.vercel.app/api/telegram` manzilini aytadi.
8. **Telegram ID:** botingizga `/start` yozing. `OWNER_TELEGRAM_ID` qo'yilmagan bo'lsa, bot ID raqamingizni aytadi. Uni Environment Variables'ga qo'shing va yana **Redeploy** qiling. Shundan keyin bot faqat sizga javob beradi va `/menu` ishlaydi.

Webhook manzili Vercel'da: `https://xxxx.vercel.app/webhook` (yoki `/api/webhook`, ikkalasi bir xil).

### Agar Vercel repo'ni topmasa
Kompyuteringizda: `git clone https://github.com/xasan-wx/ig-comment-dm-bot && cd ig-comment-dm-bot && npx vercel --prod`. Vercel CLI o'zi loyiha ochadi, keyin 3-8 qadamlarni bajaring.

---

## 1b. Railway'ga qo'yish (muqobil)

1. [railway.app](https://railway.app) → **New Project** → **Deploy from GitHub repo** → `ig-comment-dm-bot`.
2. **+ Create** → **Database** → **PostgreSQL** qo'shing va bot servisi Variables'iga `DATABASE_URL` ni reference qiling (`${{Postgres.DATABASE_URL}}`).
3. Yuqoridagi jadvaldagi o'zgaruvchilarni **Variables** ga qo'shing.
4. **Settings → Networking → Generate Domain**.
5. Railway'da Telegram bot polling rejimida o'zi ishlaydi, **🔌 Ulash** shart emas. `OWNER_TELEGRAM_ID` ni yuqoridagi 8-qadam kabi bilib olasiz.

---

## 2. Meta'da webhook'ni ulash

Meta → ilovangiz (Davrix Comment Bot) → **Instagram** → **API setup with Instagram login** → **3. Configure webhooks**:

- **Callback URL:** `https://xxxx.vercel.app/webhook` (Railway'da `https://xxxx.up.railway.app/webhook`)
- **Verify token:** `VERIFY_TOKEN` bilan aynan bir xil
- **Verify and save** bosing.
- Pastdagi ro'yxatda shu maydonlarga **Subscribe** qiling: `comments`, `messages`, `messaging_postbacks`.

Paneldagi **🔌 Ulash** tugmasi (Railway'da esa ishga tushish) akkauntingizni o'zi ham obuna qiladi (`/me/subscribed_apps`). Telegram botda **🧪 Tekshirish** tugmasi buni qayta tekshiradi.

Token'da quyidagi ruxsatlar bo'lishi kerak: `instagram_business_basic`, `instagram_business_manage_comments`, `instagram_business_manage_messages`.

---

## 3. Ilovani Publish qilish (Live)

Meta hujjatiga ko'ra webhook xabarlari kelishi uchun ilova **Live** bo'lishi kerak, Instagram akkauntingiz esa **ommaviy (public)** bo'lishi kerak.

Ilovangizning Meta sahifasida "Complete App Review" qadami faqat o'z Instagram biznes akkauntingiz uchun bot qilayotgan dasturchi uchun o'tkazib yuborilishi mumkinligi yozilgan. Publish sahifasi esa faqat Privacy policy URL so'raydi. Shuning uchun:

1. Deploy tugagach, brauzerda `https://xxxx.vercel.app/privacy` ni ochib tekshiring (bot shu sahifani o'zi beradi).
2. Meta → **App settings → Basic → Privacy policy URL** ga `https://xxxx.vercel.app/privacy` ni yozing va saqlang.
3. **Publish** tugmasini o'zingiz bosing.

Agar Publish'dan keyin ham boshqa odamlarning izohlari kelmasa, Meta `comments` uchun **Advanced Access** talab qilayotgan bo'lishi mumkin. Unda **App Review** orqali `instagram_business_manage_comments` va `instagram_business_manage_messages` uchun Advanced Access so'raladi (bot nima qilishini ko'rsatadigan screencast video bilan).

Sinash uchun o'zingizning boshqa akkauntingizni **App roles → Roles → Instagram Testers** ga qo'shib, postga `+` yozib ko'rishingiz mumkin.

Instagram cheklovlari: bitta izohga direktga faqat **1 ta** xabar (private reply) yuborish mumkin va u izohdan keyin **7 kun** ichida bo'lishi kerak. Odam tugmani bosgandan yoki javob yozgandan keyin 24 soat ichida yana xabar yuborish mumkin, shu sababli 2 bosqichli usul ishlaydi.

---

## 4. Telegram bot buyruqlari

- `/menu` — barcha sozlamalar va tugmalar:
  - 🟢/🔴 botni yoqish/o'chirish, 🔔 xabarnoma
  - 🔑 Keyword (vergul bilan bir nechta), 🎯 aniq mos / izoh ichida
  - 💬 Izohga 3 ta javob (har biri yangi qatordan)
  - 📩 1-xabar matni, 🔘 1-xabar tugmasi
  - 🔗 Havola, 📝 Havola matni, 🔘 Havola tugmasi
  - 🔀 2 bosqich (tugma → havola) / 1 bosqich (birdan havola)
  - 🖼 Postlar — barcha postlar yoki aniq postlarni belgilash
  - 📊 Statistika, 🧾 Oxirgi voqealar, 🧪 Tekshirish
- `/help` — yordam
- `/cancel` — kiritishni bekor qilish

---

## 5. Lokal ishga tushirish

```bash
npm install
cp .env.example .env   # qiymatlarni to'ldiring
node --env-file=.env src/index.js
```

## Xavfsizlik

- Tokenlar faqat Vercel/Railway o'zgaruvchilarida turadi, kodga yoki GitHub'ga yozilmaydi (`.env` `.gitignore` da).
- `APP_SECRET` qo'yilsa, Meta'dan kelmagan soxta webhook so'rovlari rad etiladi.
- Telegram bot faqat `OWNER_TELEGRAM_ID` egasiga javob beradi. Vercel'da `/api/telegram` faqat Telegram'ning maxfiy kaliti bilan kelgan so'rovlarni qabul qiladi.
- Tokenni yangilasangiz, yangisini o'zgaruvchilarda almashtirib, Redeploy qiling. Telegram tokeni o'zgarsa, panelda yana **🔌 Ulash** ni bosing.
