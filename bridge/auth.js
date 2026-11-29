import crypto from 'node:crypto';
import { config } from './config.js';

const COOKIE = 'hub_sid';
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

function sign(issuedAt) {
  return crypto.createHmac('sha256', config.accessToken).update(String(issuedAt)).digest('base64url');
}

function safeEqual(a, b) {
  const bufA = Buffer.from(String(a));
  const bufB = Buffer.from(String(b));
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/** Confronto a tempo costante con il token di accesso configurato. */
export function tokenMatches(candidate) {
  if (!candidate || typeof candidate !== 'string') return false;
  return safeEqual(candidate, config.accessToken);
}

/** Cookie di sessione stateless: timestamp firmato con HMAC(ACCESS_TOKEN). */
export function createSession() {
  const issuedAt = Date.now();
  return `${issuedAt}.${sign(issuedAt)}`;
}

export function validSession(value) {
  if (!value) return false;
  const [issuedAt, signature] = String(value).split('.');
  const ts = Number(issuedAt);
  if (!Number.isFinite(ts) || Date.now() - ts > MAX_AGE_MS) return false;
  return safeEqual(signature, sign(ts));
}

export function parseCookies(header = '') {
  const out = {};
  for (const part of String(header).split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
  }
  return out;
}

export function getSession(req) {
  return parseCookies(req.headers.cookie || '')[COOKIE];
}

export function isSecureRequest(req) {
  if (req.socket?.encrypted) return true;
  return String(req.headers['x-forwarded-proto'] || '').includes('https');
}

export function sessionCookie(value, req) {
  const secure = isSecureRequest(req) ? '; Secure' : '';
  return `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${Math.floor(MAX_AGE_MS / 1000)}${secure}`;
}

export function clearCookie(req) {
  const secure = isSecureRequest(req) ? '; Secure' : '';
  return `${COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secure}`;
}

export { COOKIE };
