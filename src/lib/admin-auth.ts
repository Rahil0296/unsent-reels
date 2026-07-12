/**
 * admin-auth.ts — single-admin session handling.
 *
 * What: Password verification and the signed session cookie for the one
 * admin account (the site owner). No user accounts exist — this is the only
 * authentication in the app.
 *
 * How the session works: on login the server issues a token
 * `<expiresAtMs>.<hmac>` where the HMAC (SHA-256, keyed with SESSION_SECRET)
 * covers the expiry. The cookie never contains the password, and the token
 * is self-authenticating: tampering with the expiry breaks the signature.
 *
 * Security notes:
 * - Password comparison hashes BOTH sides with SHA-256 and compares digests
 *   with crypto.timingSafeEqual: constant-time (no early-exit on the first
 *   wrong byte, which is what makes naive === comparisons leak timing), and
 *   the digests are always the same length, which timingSafeEqual requires.
 * - Signature verification is also timingSafeEqual — an attacker can't
 *   byte-by-byte forge an HMAC via response timing.
 * - Tokens are stateless: logout deletes the cookie, and 24h expiry plus
 *   SESSION_SECRET rotation bound token lifetime (see DECISIONS.md for the
 *   revocation tradeoff).
 * - `import 'server-only'`: SESSION_SECRET and ADMIN_PASSWORD comparisons
 *   can never be bundled client-side.
 */
import 'server-only';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';
import { env } from '@/lib/env';

export const ADMIN_COOKIE = 'admin_session';

const SESSION_TTL_SECONDS = 24 * 60 * 60;

/** Spec §7: httpOnly + secure + sameSite strict, 24h. */
export const sessionCookieOptions = {
  httpOnly: true,
  secure: true,
  sameSite: 'strict',
  path: '/',
  maxAge: SESSION_TTL_SECONDS,
} as const;

function sha256(text: string): Buffer {
  return createHash('sha256').update(text, 'utf8').digest();
}

function sign(payload: string): string {
  return createHmac('sha256', env.SESSION_SECRET).update(payload, 'utf8').digest('hex');
}

/** Constant-time password check (see module notes). */
export function verifyPassword(candidate: string): boolean {
  return timingSafeEqual(sha256(candidate), sha256(env.ADMIN_PASSWORD));
}

/** Issue a fresh signed session token valid for 24 hours. */
export function createSessionToken(now: number = Date.now()): string {
  const expiresAt = now + SESSION_TTL_SECONDS * 1000;
  return `${expiresAt}.${sign(`admin-session.${expiresAt}`)}`;
}

/**
 * Verify a token's shape, signature, and expiry. Shape is checked first so
 * garbage input can't reach Buffer parsing with unexpected lengths.
 */
export function verifySessionToken(token: string, now: number = Date.now()): boolean {
  const dot = token.indexOf('.');
  if (dot === -1) return false;
  const expiresAtRaw = token.slice(0, dot);
  const signature = token.slice(dot + 1);
  if (!/^\d{1,15}$/.test(expiresAtRaw) || !/^[0-9a-f]{64}$/.test(signature)) return false;

  const expected = sign(`admin-session.${expiresAtRaw}`);
  if (!timingSafeEqual(Buffer.from(signature, 'hex'), Buffer.from(expected, 'hex'))) {
    return false;
  }
  return Number(expiresAtRaw) > now;
}

/** Does the current request carry a valid admin session cookie? */
export async function isAdminRequest(): Promise<boolean> {
  const store = await cookies();
  const token = store.get(ADMIN_COOKIE)?.value;
  return token !== undefined && verifySessionToken(token);
}
