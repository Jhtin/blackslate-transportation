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

export const LOGIN_MAX_ATTEMPTS = 5;
export const LOGIN_GLOBAL_MAX_ATTEMPTS = 15;
export const LOGIN_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
export const LOGIN_LOCKOUT_MS = 15 * 60 * 1000; // 15 minutes
export const PUBLIC_VERIFY_MAX_ATTEMPTS = 15;
export const PUBLIC_VERIFY_WINDOW_MS = 15 * 60 * 1000;
export const PUBLIC_VERIFY_LOCKOUT_MS = 15 * 60 * 1000;

function getSessionSecret(env: AppEnv): string | null {
  const s = (env.SESSION_SECRET || '').trim();
  if (s.length > 0) return s;
  const fallback = (env.ADMIN_PASSWORD || '').trim();
  if (fallback.length > 0) return fallback;
  return null;
}

/**
 * Strictly trust Cloudflare's edge-injected CF-Connecting-IP header.
 * Never trust client-spoofable X-Forwarded-For headers.
 */
export function getClientIp(request: Request): string {
  const cfIp = request.headers.get('CF-Connecting-IP')?.trim();
  if (cfIp && cfIp.length <= 64) return cfIp;
  return 'local-dev';
}

/**
 * CSRF protection via Origin / Referer / Sec-Fetch-Site validation on state-changing requests.
 */
export function verifySameOrigin(request: Request, env: AppEnv): boolean {
  const method = request.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return true;
  }

  const reqOrigin = new URL(request.url).origin;
  const allowedOrigins = new Set<string>([reqOrigin]);
  if (env.APP_URL) {
    try {
      allowedOrigins.add(new URL(env.APP_URL).origin);
    } catch {
      // ignore invalid APP_URL
    }
  }

  const secFetchSite = request.headers.get('Sec-Fetch-Site')?.trim().toLowerCase();
  if (secFetchSite && secFetchSite === 'cross-site') {
    return false;
  }

  const origin = request.headers.get('Origin')?.trim();
  if (origin) {
    if (origin === 'null') return false;
    return allowedOrigins.has(origin);
  }

  const referer = request.headers.get('Referer')?.trim();
  if (referer) {
    try {
      return allowedOrigins.has(new URL(referer).origin);
    } catch {
      return false;
    }
  }

  // Non-browser API clients without Origin/Referer/Sec-Fetch-Site are allowed when authenticated
  return true;
}

async function checkBucketRateLimit(
  db: D1Database,
  table: 'admin_login_attempts' | 'public_rate_limits',
  keyCol: 'ip' | 'bucket',
  keyVal: string,
  maxAttempts: number,
  windowMs: number,
  nowMs: number
): Promise<{ allowed: boolean; retryAfterSeconds?: number; remainingAttempts: number }> {
  try {
    const row = await db
      .prepare(`SELECT failed_count, first_failed_at, locked_until FROM ${table} WHERE ${keyCol} = ?`)
      .bind(keyVal)
      .first<{ failed_count: number; first_failed_at: string; locked_until: string | null }>();
    if (!row) {
      return { allowed: true, remainingAttempts: maxAttempts };
    }
    if (row.locked_until) {
      const lockMs = new Date(row.locked_until).getTime();
      if (Number.isFinite(lockMs) && lockMs > nowMs) {
        return {
          allowed: false,
          retryAfterSeconds: Math.max(1, Math.ceil((lockMs - nowMs) / 1000)),
          remainingAttempts: 0,
        };
      }
    }
    const firstMs = new Date(row.first_failed_at).getTime();
    if (!Number.isFinite(firstMs) || nowMs - firstMs > windowMs) {
      return { allowed: true, remainingAttempts: maxAttempts };
    }
    const remaining = Math.max(0, maxAttempts - Number(row.failed_count || 0));
    return { allowed: remaining > 0, remainingAttempts: remaining };
  } catch {
    return { allowed: true, remainingAttempts: maxAttempts };
  }
}

async function recordBucketFailure(
  db: D1Database,
  table: 'admin_login_attempts' | 'public_rate_limits',
  keyCol: 'ip' | 'bucket',
  keyVal: string,
  maxAttempts: number,
  windowMs: number,
  lockoutMs: number,
  nowMs: number
): Promise<{ locked: boolean; failedCount: number; retryAfterSeconds?: number }> {
  const nowIso = new Date(nowMs).toISOString();
  try {
    const row = await db
      .prepare(`SELECT failed_count, first_failed_at FROM ${table} WHERE ${keyCol} = ?`)
      .bind(keyVal)
      .first<{ failed_count: number; first_failed_at: string }>();
    const firstMs = row ? new Date(row.first_failed_at).getTime() : 0;
    const withinWindow = row && Number.isFinite(firstMs) && nowMs - firstMs <= windowMs;
    const nextCount = withinWindow ? Number(row.failed_count || 0) + 1 : 1;
    const nextFirst = withinWindow ? row.first_failed_at : nowIso;
    const isLocked = nextCount >= maxAttempts;
    const lockedUntil = isLocked ? new Date(nowMs + lockoutMs).toISOString() : null;

    await db
      .prepare(
        `INSERT INTO ${table} (${keyCol}, failed_count, first_failed_at, locked_until)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(${keyCol}) DO UPDATE SET
           failed_count = excluded.failed_count,
           first_failed_at = excluded.first_failed_at,
           locked_until = excluded.locked_until`
      )
      .bind(keyVal, nextCount, nextFirst, lockedUntil)
      .run();

    return {
      locked: isLocked,
      failedCount: nextCount,
      retryAfterSeconds: isLocked ? Math.ceil(lockoutMs / 1000) : undefined,
    };
  } catch {
    return { locked: false, failedCount: 1 };
  }
}

export async function checkLoginRateLimit(
  db: D1Database,
  ip: string,
  nowMs = Date.now()
): Promise<{ allowed: boolean; retryAfterSeconds?: number; remainingAttempts: number }> {
  const [perIp, globalRes] = await Promise.all([
    checkBucketRateLimit(db, 'admin_login_attempts', 'ip', ip, LOGIN_MAX_ATTEMPTS, LOGIN_WINDOW_MS, nowMs),
    checkBucketRateLimit(db, 'admin_login_attempts', 'ip', '__global__', LOGIN_GLOBAL_MAX_ATTEMPTS, LOGIN_WINDOW_MS, nowMs),
  ]);
  if (!perIp.allowed) return perIp;
  if (!globalRes.allowed) return globalRes;
  return {
    allowed: true,
    remainingAttempts: Math.min(perIp.remainingAttempts, globalRes.remainingAttempts),
  };
}

export async function recordFailedLogin(
  db: D1Database,
  ip: string,
  nowMs = Date.now()
): Promise<{ locked: boolean; failedCount: number; retryAfterSeconds?: number }> {
  const [perIp, globalRes] = await Promise.all([
    recordBucketFailure(db, 'admin_login_attempts', 'ip', ip, LOGIN_MAX_ATTEMPTS, LOGIN_WINDOW_MS, LOGIN_LOCKOUT_MS, nowMs),
    recordBucketFailure(db, 'admin_login_attempts', 'ip', '__global__', LOGIN_GLOBAL_MAX_ATTEMPTS, LOGIN_WINDOW_MS, LOGIN_LOCKOUT_MS, nowMs),
  ]);
  return {
    locked: perIp.locked || globalRes.locked,
    failedCount: perIp.failedCount,
    retryAfterSeconds: perIp.retryAfterSeconds || globalRes.retryAfterSeconds,
  };
}

export async function clearLoginRateLimit(db: D1Database, ip: string): Promise<void> {
  try {
    await db.prepare('DELETE FROM admin_login_attempts WHERE ip = ?').bind(ip).run();
    await db.prepare('DELETE FROM admin_login_attempts WHERE ip = ?').bind('__global__').run();
  } catch {
    // ignore
  }
}

export async function checkPublicRateLimit(
  db: D1Database,
  scope: string,
  ip: string,
  nowMs = Date.now()
): Promise<{ allowed: boolean; retryAfterSeconds?: number; remainingAttempts: number }> {
  return checkBucketRateLimit(
    db,
    'public_rate_limits',
    'bucket',
    `${scope}:${ip}`,
    PUBLIC_VERIFY_MAX_ATTEMPTS,
    PUBLIC_VERIFY_WINDOW_MS,
    nowMs
  );
}

export async function recordPublicRateLimitFailure(
  db: D1Database,
  scope: string,
  ip: string,
  nowMs = Date.now()
): Promise<{ locked: boolean; failedCount: number; retryAfterSeconds?: number }> {
  return recordBucketFailure(
    db,
    'public_rate_limits',
    'bucket',
    `${scope}:${ip}`,
    PUBLIC_VERIFY_MAX_ATTEMPTS,
    PUBLIC_VERIFY_WINDOW_MS,
    PUBLIC_VERIFY_LOCKOUT_MS,
    nowMs
  );
}

export async function clearPublicRateLimit(db: D1Database, scope: string, ip: string): Promise<void> {
  try {
    await db.prepare('DELETE FROM public_rate_limits WHERE bucket = ?').bind(`${scope}:${ip}`).run();
  } catch {
    // ignore
  }
}

export async function createSessionCookie(env: AppEnv, isHttps: boolean): Promise<string> {
  const secret = getSessionSecret(env);
  if (!secret) {
    throw new Error('Admin session secret is not configured.');
  }
  const expiresAt = Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS;
  const nonceBytes = new Uint8Array(16);
  crypto.getRandomValues(nonceBytes);
  const payload = `admin.${expiresAt}.${toHex(nonceBytes)}`;
  const sig = await hmacSign(payload, secret);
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

async function parseAndVerifySessionToken(
  request: Request,
  env: AppEnv
): Promise<{ nonce: string; expiresAt: number } | null> {
  const secret = getSessionSecret(env);
  if (!secret) return null;

  const cookies = parseCookies(request.headers.get('Cookie'));
  const token = cookies[COOKIE_NAME];
  if (!token) return null;

  const segments = token.split('.');
  if (segments.length !== 4) return null;
  const [role, expStr, nonce, sigHex] = segments;
  if (role !== 'admin' || !nonce) return null;

  const expiresAt = Number.parseInt(expStr, 10);
  if (!Number.isFinite(expiresAt) || expiresAt < Math.floor(Date.now() / 1000)) {
    return null;
  }

  const payload = `${role}.${expStr}.${nonce}`;
  const expectedSigHex = await hmacSign(payload, secret);
  const actualBytes = fromHex(sigHex);
  const expectedBytes = fromHex(expectedSigHex);
  if (!actualBytes || !expectedBytes) return null;
  if (!constantTimeEqual(actualBytes, expectedBytes)) return null;

  return { nonce, expiresAt };
}

export async function revokeSessionToken(request: Request, env: AppEnv): Promise<void> {
  const parsed = await parseAndVerifySessionToken(request, env);
  if (!parsed) return;
  try {
    const nowSec = Math.floor(Date.now() / 1000);
    await env.DB.prepare(
      `INSERT OR REPLACE INTO revoked_sessions (nonce, expires_at) VALUES (?, ?)`
    )
      .bind(parsed.nonce, parsed.expiresAt)
      .run();
    await env.DB.prepare(`DELETE FROM revoked_sessions WHERE expires_at < ?`).bind(nowSec).run();
  } catch {
    // Non-fatal if table absent in minimal test environment
  }
}

export async function isAuthenticatedAdmin(request: Request, env: AppEnv): Promise<boolean> {
  const parsed = await parseAndVerifySessionToken(request, env);
  if (!parsed) return false;
  try {
    const revoked = await env.DB.prepare(`SELECT nonce FROM revoked_sessions WHERE nonce = ?`)
      .bind(parsed.nonce)
      .first<{ nonce: string }>();
    if (revoked) return false;
  } catch {
    // If table doesn't exist in minimal test environment, continue with signature check
  }
  return true;
}
