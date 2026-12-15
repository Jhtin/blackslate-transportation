import type { AppEnv } from '../types';

const COOKIE_NAME = 'blackslate_admin_session';
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

const encoder = new TextEncoder();

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function fromHex(hex: string): Uint8Array | null {
  if (hex.length % 2 !== 0) return null;
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < hex.length; i += 2) {
    const byte = Number.parseInt(hex.slice(i, i + 2), 16);
    if (Number.isNaN(byte)) return null;
    out[i / 2] = byte;
  }
  return out;
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

async function sha256Bytes(value: string): Promise<Uint8Array> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(value));
  return new Uint8Array(digest);
}

export async function verifyAdminPassword(input: string, env: AppEnv): Promise<boolean> {
  const expected = env.ADMIN_PASSWORD;
  if (!expected || expected.trim().length === 0) {
    return false;
  }
  const [hashA, hashB] = await Promise.all([sha256Bytes(input), sha256Bytes(expected)]);
  return constantTimeEqual(hashA, hashB);
}

async function hmacSign(payload: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(payload));
  return toHex(new Uint8Array(sig));
}

function getSessionSecret(env: AppEnv): string {
  return env.SESSION_SECRET || env.ADMIN_PASSWORD || 'ephemeral-missing-secret';
}

export async function createSessionCookie(env: AppEnv, isHttps: boolean): Promise<string> {
  const expiresAt = Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS;
  const nonceBytes = new Uint8Array(16);
  crypto.getRandomValues(nonceBytes);
  const payload = `admin.${expiresAt}.${toHex(nonceBytes)}`;
  const sig = await hmacSign(payload, getSessionSecret(env));
  const value = `${payload}.${sig}`;

  const parts = [
    `${COOKIE_NAME}=${value}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${SESSION_TTL_SECONDS}`,
  ];
  if (isHttps) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

export function clearSessionCookie(isHttps: boolean): string {
  const parts = [
    `${COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
  ];
  if (isHttps) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

function parseCookies(cookieHeader: string | null): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) result[k] = v;
  }
  return result;
}

export async function isAuthenticatedAdmin(request: Request, env: AppEnv): Promise<boolean> {
  const cookies = parseCookies(request.headers.get('Cookie'));
  const token = cookies[COOKIE_NAME];
  if (!token) return false;

  const segments = token.split('.');
  if (segments.length !== 4) return false;
  const [role, expStr, nonce, sigHex] = segments;
  if (role !== 'admin') return false;

  const expiresAt = Number.parseInt(expStr, 10);
  if (!Number.isFinite(expiresAt) || expiresAt < Math.floor(Date.now() / 1000)) {
    return false;
  }

  const payload = `${role}.${expStr}.${nonce}`;
  const expectedSigHex = await hmacSign(payload, getSessionSecret(env));
  const actualBytes = fromHex(sigHex);
  const expectedBytes = fromHex(expectedSigHex);
  if (!actualBytes || !expectedBytes) return false;

  return constantTimeEqual(actualBytes, expectedBytes);
}
