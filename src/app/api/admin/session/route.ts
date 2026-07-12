/**
 * /api/admin/session — POST logs in, DELETE logs out.
 *
 * Order in POST: parse body → rate limit → constant-time password check →
 * issue signed cookie. Rate limiting sits before verification so password
 * guessing costs attempts even when the guesses are garbage.
 *
 * Security notes:
 * - The 401 is identical for every wrong password (no hints, no timing
 *   signal — the comparison is constant-time in admin-auth.ts).
 * - Nothing sensitive is ever logged: failed attempts log only the event.
 * - The cookie is httpOnly + secure + sameSite strict + HMAC-signed (§7).
 */
import { z } from 'zod';
import { cookies } from 'next/headers';
import {
  ADMIN_COOKIE,
  createSessionToken,
  sessionCookieOptions,
  verifyPassword,
} from '@/lib/admin-auth';
import { checkLoginRateLimit, getClientIp, hashIp } from '@/lib/ratelimit';

const loginSchema = z.strictObject({
  // Generous max: real passwords are 32+ chars; the cap just bounds work.
  password: z.string().min(1).max(256),
});

export async function POST(request: Request): Promise<Response> {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return Response.json({ error: 'invalid_body' }, { status: 400 });
  }
  const body = loginSchema.safeParse(rawBody);
  if (!body.success) {
    return Response.json({ error: 'invalid_body' }, { status: 400 });
  }

  // 5 attempts / 15 min / IP hash — brute-force throttle (CLAUDE.md §7).
  const rate = await checkLoginRateLimit(hashIp(getClientIp(request)));
  if (!rate.allowed) {
    return Response.json(
      { error: 'rate_limited' },
      { status: 429, headers: { 'Retry-After': String(rate.retryAfterSeconds ?? 900) } },
    );
  }

  if (!verifyPassword(body.data.password)) {
    console.error('[admin] failed login attempt');
    return Response.json({ error: 'invalid_credentials' }, { status: 401 });
  }

  const store = await cookies();
  store.set(ADMIN_COOKIE, createSessionToken(), sessionCookieOptions);
  return Response.json({ ok: true });
}

export async function DELETE(): Promise<Response> {
  // Logout: overwrite the cookie with an immediately-expiring empty value.
  const store = await cookies();
  store.set(ADMIN_COOKIE, '', { ...sessionCookieOptions, maxAge: 0 });
  return new Response(null, { status: 204 });
}
