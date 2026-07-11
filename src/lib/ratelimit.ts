/**
 * ratelimit.ts — Upstash limiter config + IP identity helpers.
 *
 * What: The sliding-window rate limiter for submissions, plus the helpers
 * that turn a request into a privacy-safe identity (salted IP hash).
 *
 * Why: Anonymous submission with an LLM call behind it is an abuse magnet —
 * without a limiter, one script could flood the human review queue and burn
 * the Gemini quota in minutes. A sliding window (not a fixed hourly bucket)
 * prevents the classic "10 requests straddling the window boundary" burst.
 *
 * Security notes:
 * - Raw IPs never leave this module and are never stored or logged. The
 *   limiter key AND the database column both use SHA-256(ip + IP_HASH_SALT);
 *   the salt keeps the hash from being reversed with a rainbow table of the
 *   IPv4 space.
 * - FAIL OPEN by design: if Upstash is unreachable, submissions are allowed
 *   (and the failure is logged). Tradeoff accepted in CLAUDE.md §5: a Redis
 *   outage must not take the whole site down; moderation + the human queue
 *   still gate every post, so failing open here risks quota, not safety.
 */
import 'server-only';
import { createHash } from 'node:crypto';
import { Ratelimit } from '@upstash/ratelimit';
import { Redis } from '@upstash/redis';
import { env } from '@/lib/env';

const redis = new Redis({
  url: env.UPSTASH_REDIS_REST_URL,
  token: env.UPSTASH_REDIS_REST_TOKEN,
});

/** Submissions: 5 per rolling hour per IP hash (CLAUDE.md §5). */
const submitLimiter = new Ratelimit({
  redis,
  limiter: Ratelimit.slidingWindow(5, '1 h'),
  prefix: 'rl:submit',
  // Fail open on slow/unreachable Redis: after 2s the request passes rather
  // than hanging the submission endpoint (see module notes on the tradeoff).
  timeout: 2_000,
});

/**
 * Best-effort client IP. On Vercel, `x-forwarded-for` is set by the platform
 * and its leftmost entry is the real client — it cannot be spoofed there
 * because the proxy overwrites inbound values. In local dev the header may be
 * absent (or client-supplied), so all local traffic shares one bucket.
 */
export function getClientIp(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded !== null && forwarded.length > 0) {
    // May be a comma-separated chain; the first hop is the client.
    return forwarded.split(',')[0].trim();
  }
  return request.headers.get('x-real-ip') ?? 'unknown';
}

/**
 * Privacy-preserving IP identity: hex SHA-256 of ip + server salt.
 * Deterministic (same IP → same hash, enabling abuse correlation) but not
 * reversible without the salt.
 */
export function hashIp(ip: string): string {
  return createHash('sha256').update(`${ip}${env.IP_HASH_SALT}`).digest('hex');
}

export interface RateLimitDecision {
  allowed: boolean;
  /** Present when blocked; seconds until the window frees up. */
  retryAfterSeconds?: number;
}

/**
 * Check the submission limiter for an IP hash. Never throws: an Upstash
 * failure logs and fails open (the request proceeds).
 */
export async function checkSubmitRateLimit(ipHash: string): Promise<RateLimitDecision> {
  try {
    const result = await submitLimiter.limit(ipHash);
    if (result.success) {
      return { allowed: true };
    }
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((result.reset - Date.now()) / 1000)),
    };
  } catch (error: unknown) {
    // FAIL OPEN (documented tradeoff): log the outage, let the request pass.
    console.error(
      '[ratelimit] Upstash unreachable — failing open:',
      error instanceof Error ? error.message : 'unknown error',
    );
    return { allowed: true };
  }
}
