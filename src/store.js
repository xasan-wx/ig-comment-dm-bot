import fs from 'node:fs';
import path from 'node:path';
import { config, DEFAULT_SETTINGS, normalizeSettings } from './config.js';

const MAX_LOGS = 200;
const MAX_PROCESSED = 5000;

let backend;

// ---------- PostgreSQL ----------
async function createPgBackend() {
  const { default: pg } = await import('pg');
  const pool = new pg.Pool({
    connectionString: config.databaseUrl,
    max: config.isServerless ? 2 : 10,
    ssl: /localhost|127\.0\.0\.1|\.railway\.internal/.test(config.databaseUrl) ? false : { rejectUnauthorized: false },
  });
  await pool.query(`
    CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value JSONB NOT NULL);
    CREATE TABLE IF NOT EXISTS processed_comments (id TEXT PRIMARY KEY, created_at TIMESTAMPTZ DEFAULT now());
    CREATE TABLE IF NOT EXISTS event_logs (id SERIAL PRIMARY KEY, data JSONB NOT NULL, created_at TIMESTAMPTZ DEFAULT now());
  `);
  const get = async (key) => {
    const r = await pool.query('SELECT value FROM kv WHERE key=$1', [key]);
    return r.rows[0]?.value;
  };
  const set = (key, value) =>
    pool.query(
      'INSERT INTO kv(key,value) VALUES($1,$2) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value',
      [key, JSON.stringify(value)],
    );
  return {
    name: 'postgres',
    get,
    set,
    async markProcessed(id) {
      const r = await pool.query('INSERT INTO processed_comments(id) VALUES($1) ON CONFLICT DO NOTHING', [id]);
      if (Math.random() < 0.02) {
        await pool.query(
          `DELETE FROM processed_comments WHERE id IN (SELECT id FROM processed_comments ORDER BY created_at DESC OFFSET ${MAX_PROCESSED})`,
        );
      }
      return r.rowCount === 1;
    },
    async addLog(entry) {
      await pool.query('INSERT INTO event_logs(data) VALUES($1)', [JSON.stringify(entry)]);
      if (Math.random() < 0.05) {
        await pool.query(
          `DELETE FROM event_logs WHERE id IN (SELECT id FROM event_logs ORDER BY id DESC OFFSET ${MAX_LOGS})`,
        );
      }
    },
    async getLogs(limit = 50) {
      const r = await pool.query('SELECT data FROM event_logs ORDER BY id DESC LIMIT $1', [limit]);
      return r.rows.map((x) => x.data);
    },
  };
}

// ---------- JSON fayl ----------
function createFileBackend() {
  const dir = path.resolve(config.dataDir);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'store.json');
  let data = { kv: {}, processed: [], logs: [] };
  try {
    data = { ...data, ...JSON.parse(fs.readFileSync(file, 'utf8')) };
  } catch {
    /* yangi fayl */
  }
  const processedSet = new Set(data.processed);
  let timer;
  const save = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      data.processed = [...processedSet].slice(-MAX_PROCESSED);
      const tmp = file + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(data));
      fs.renameSync(tmp, file);
    }, 200);
  };
  return {
    name: `json (${file})`,
    async get(key) {
      return data.kv[key];
    },
    async set(key, value) {
      data.kv[key] = value;
      save();
    },
    async markProcessed(id) {
      if (processedSet.has(id)) return false;
      processedSet.add(id);
      save();
      return true;
    },
    async addLog(entry) {
      data.logs.unshift(entry);
      data.logs = data.logs.slice(0, MAX_LOGS);
      save();
    },
    async getLogs(limit = 50) {
      return data.logs.slice(0, limit);
    },
  };
}

let initPromise;
export function initStore() {
  if (!initPromise) {
    initPromise = (async () => {
      backend = config.databaseUrl ? await createPgBackend() : createFileBackend();
      console.log(`[store] saqlash: ${backend.name}`);
      if (config.isServerless && !config.databaseUrl) {
        console.warn("[store] DIQQAT: Vercel'da DATABASE_URL yo'q, sozlamalar saqlanib qolmaydi. Neon Postgres ulang.");
      }
      if (!(await backend.get('settings'))) await backend.set('settings', DEFAULT_SETTINGS);
    })().catch((e) => {
      initPromise = undefined;
      throw e;
    });
  }
  return initPromise;
}

export const kvGet = (key) => backend.get(key);
export const kvSet = (key, value) => backend.set(key, value);
export const storeName = () => backend?.name;

/** Navbatdagi raqamni qaytaradi (izoh javoblarini aylantirish uchun) */
export async function nextCounter(key) {
  const n = Number((await backend.get(key)) || 0);
  await backend.set(key, n + 1);
  return n;
}

export async function getSettings() {
  return normalizeSettings((await backend.get('settings')) || {});
}

export async function saveSettings(patch) {
  const current = await getSettings();
  const next = normalizeSettings({ ...current, ...patch });
  await backend.set('settings', next);
  return next;
}

export const markProcessed = (id) => backend.markProcessed(String(id));

// Tugmali xabar olgan, hali havola olmagan foydalanuvchilar
export async function setPending(igsid, info) {
  const pending = (await backend.get('pending')) || {};
  pending[igsid] = { ...info, at: Date.now() };
  // 8 kundan eskilarini tozalash
  const cutoff = Date.now() - 8 * 24 * 3600 * 1000;
  for (const [k, v] of Object.entries(pending)) if (v.at < cutoff) delete pending[k];
  await backend.set('pending', pending);
}

export async function takePending(igsid) {
  const pending = (await backend.get('pending')) || {};
  const item = pending[igsid];
  if (item) {
    delete pending[igsid];
    await backend.set('pending', pending);
  }
  return item;
}

export async function addLog(entry) {
  try {
    await backend.addLog({ at: new Date().toISOString(), ...entry });
  } catch (e) {
    console.error('[store] log xatosi', e.message);
  }
}

export const getLogs = (limit) => backend.getLogs(limit);

export async function getStats() {
  return (await backend.get('stats')) || { comments: 0, replies: 0, dms: 0, links: 0, errors: 0 };
}

export async function bumpStat(key) {
  const s = await getStats();
  s[key] = (s[key] || 0) + 1;
  await backend.set('stats', s);
}
