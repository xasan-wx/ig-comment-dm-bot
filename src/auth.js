import crypto from 'node:crypto';
import { config } from './config.js';

const COOKIE = 'panel_session';
const MAX_AGE = 30 * 24 * 3600 * 1000;

const key = () => crypto.createHash('sha256').update('panel:' + config.adminPassword).digest();

function sign(value) {
  return crypto.createHmac('sha256', key()).update(value).digest('hex');
}

export function makeSession() {
  const exp = String(Date.now() + MAX_AGE);
  return `${exp}.${sign(exp)}`;
}

function readCookie(req) {
  const raw = req.headers.cookie || '';
  for (const part of raw.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === COOKIE) return decodeURIComponent(v.join('='));
  }
  return '';
}

export function isLoggedIn(req) {
  if (!config.adminPassword) return false;
  const [exp, sig] = readCookie(req).split('.');
  if (!exp || !sig || Number(exp) < Date.now()) return false;
  const good = sign(exp);
  return sig.length === good.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good));
}

export function checkPassword(pw) {
  if (!config.adminPassword) return false;
  const a = crypto.createHash('sha256').update(String(pw || '')).digest();
  const b = crypto.createHash('sha256').update(config.adminPassword).digest();
  return crypto.timingSafeEqual(a, b);
}

export function setSessionCookie(res, req) {
  const secure = req.secure || req.get('x-forwarded-proto') === 'https';
  res.setHeader(
    'Set-Cookie',
    `${COOKIE}=${encodeURIComponent(makeSession())}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${MAX_AGE / 1000}${secure ? '; Secure' : ''}`,
  );
}

export function clearSessionCookie(res) {
  res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
}

export function requireAuth(req, res, next) {
  if (isLoggedIn(req)) return next();
  return res.status(401).json({ error: 'Kirish kerak' });
}
