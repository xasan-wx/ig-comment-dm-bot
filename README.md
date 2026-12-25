# Davrix DM Bot — Instagram izohga DM bot

ManyChat'dagi "comment to DM" avtomatikasining o'zingizniki. Kimdir Instagram postingiz yoki reelsingizga keyword (masalan `+`) yozsa:

1. bot izohga 3 ta javobdan birini yozadi (navbat bilan);
2. izoh yozgan odamga direktga tugmali xabar yuboradi;
3. odam tugmani bosgach, havola (masalan Telegram kanal) tugmasi bilan xabar keladi.

Sozlamalarni 2 joydan o'zgartirasiz:
- **Sayt paneli** — ManyChat kabi: chapda sozlamalar, o'ngda telefonda qanday ko'rinishi.
- **Telegram bot (Davrix DM Bot)** — `/menu` orqali keyword, javoblar, matnlar, havola, postlar, yoqish/o'chirish. Har bir DM haqida sizga xabar keladi.

Telegram faqat boshqaruv uchun, Instagram foydalanuvchilariga Telegram'dan hech narsa bormaydi.

---

## Tuzilishi

| Fayl | Vazifasi |
|---|---|
| `src/index.js` | Express server: `/webhook`, `/privacy`, panel API, sayt |
| `src/webhook.js` | Instagram izoh va postback'larni qayta ishlash |
| `src/instagram.js` | Instagram Graph API (graph.instagram.com) chaqiruvlari |
| `src/telegram.js` | Telegram boshqaruv boti (long polling) |
| `src/store.js` | Saqlash: PostgreSQL (`DATABASE_URL` bo'lsa) yoki JSON fayl |
| `public/` | Sayt paneli |

---

## 1. Railway'ga qo'yish

1. [railway.app](https://railway.app) → **New Project** → **Deploy from GitHub repo** → `ig-comment-dm-bot` ni tanlang.
2. **Saqlash uchun PostgreSQL qo'shing (tavsiya):** loyiha ichida **+ Create** → **Database** → **PostgreSQL**. Keyin bot servisining **Variables** bo'limida **Add Reference** (yoki `${{Postgres.DATABASE_URL}}`) bilan `DATABASE_URL` ni ulang. Postgres bo'lmasa sozlamalar JSON faylda saqlanadi va har deploy'da o'chib ketadi.
3. Bot servisi → **Variables** → quyidagilarni qo'shing:

| O'zgaruvchi | Qayerdan olinadi |
|---|---|
| `IG_TOKEN` | Meta → ilovangiz → Instagram → **API setup with Instagram login** → Generate token |
| `VERIFY_TOKEN` | O'zingiz o'ylab topgan istalgan so'z (masalan `davrix_2026_xyz`) |
| `APP_SECRET` | Meta → Instagram → API setup → **Instagram app secret** (ixtiyoriy, lekin tavsiya) |
| `TELEGRAM_BOT_TOKEN` | @BotFather bergan token |
| `OWNER_TELEGRAM_ID` | Sizning Telegram ID'ingiz (bilmasangiz bo'sh qoldiring, pastga qarang) |
| `ADMIN_PASSWORD` | Sayt paneliga kirish paroli |

4. **Settings → Networking → Generate Domain** — sizga `https://xxxx.up.railway.app` manzil beradi.
5. Deploy tugagach **Deployments → View logs** da shular chiqishi kerak:
   - `[server] ... portda ishlayapti`
   - `[telegram] @... ishga tushdi (polling)`
   - `[instagram] webhook obunasi yoqildi`

### Telegram ID'ingizni bilish
`OWNER_TELEGRAM_ID` ni bo'sh qoldirib deploy qiling, Telegram botingizga `/start` yozing. Bot ID raqamingizni aytadi. Shu raqamni Variables'ga qo'ying (Railway o'zi qayta ishga tushiradi). Shundan keyin bot faqat sizga javob beradi.

---

## 2. Meta'da webhook'ni ulash

Meta → ilovangiz (Davrix Comment Bot) → **Instagram** → **API setup with Instagram login** → **3. Configure webhooks**:

- **Callback URL:** `https://xxxx.up.railway.app/webhook`
- **Verify token:** Railway'dagi `VERIFY_TOKEN` bilan aynan bir xil
- **Verify and save** bosing.
- Pastdagi ro'yxatda shu maydonlarga **Subscribe** qiling: `comments`, `messages`, `messaging_postbacks`.

Bot ishga tushganda akkauntingizni o'zi ham obuna qiladi (`/me/subscribed_apps`). Telegram botda **🧪 Tekshirish** tugmasi buni qayta tekshiradi.

Token'da quyidagi ruxsatlar bo'lishi kerak: `instagram_business_basic`, `instagram_business_manage_comments`, `instagram_business_manage_messages`.

---

## 3. Ilovani Publish qilish (Live)

Meta hujjatiga ko'ra webhook xabarlari kelishi uchun ilova **Live** bo'lishi kerak, Instagram akkauntingiz esa **ommaviy (public)** bo'lishi kerak.

Ilovangizning Meta sahifasida "Complete App Review" qadami faqat o'z Instagram biznes akkauntingiz uchun bot qilayotgan dasturchi uchun o'tkazib yuborilishi mumkinligi yozilgan. Publish sahifasi esa faqat Privacy policy URL so'raydi. Shuning uchun:

1. Railway'da deploy tugagach, brauzerda `https://xxxx.up.railway.app/privacy` ni ochib tekshiring (bot shu sahifani o'zi beradi).
2. Meta → **App settings → Basic → Privacy policy URL** ga `https://xxxx.up.railway.app/privacy` ni yozing va saqlang.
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

- Tokenlar faqat Railway Variables'da turadi, kodga yoki GitHub'ga yozilmaydi (`.env` `.gitignore` da).
- `APP_SECRET` qo'yilsa, Meta'dan kelmagan soxta webhook so'rovlari rad etiladi.
- Telegram bot faqat `OWNER_TELEGRAM_ID` egasiga javob beradi.
- Hammasi ishlagach, tokenlarni yangilashni rejalashtirgan bo'lsangiz, yangisini Railway Variables'da almashtirsangiz kifoya.
