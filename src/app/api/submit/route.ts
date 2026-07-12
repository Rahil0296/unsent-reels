/**
 * POST /api/submit — the submission pipeline.
 *
 * Order of operations (CLAUDE.md §5 — do not reorder):
 *   1. Parse & Zod-validate the body   (free, rejects malformed requests)
 *   2. Rate limit per IP hash          (cheap, guards everything below)
 *   3. URL allowlist validation        (cheap, pure logic)
 *   4. LLM moderation                  (expensive: network + quota)
 *   5. Insert via service-role client  (the write — last, only if all passed)
 *
 * The ordering is cost-based defense: each step is more expensive than the
 * one before it, so invalid/abusive requests are shed as early and cheaply
 * as possible, and the Gemini quota is only ever spent on requests that are
 * well-formed, within limits, and pointing at an allowlisted platform.
 *
 * Security notes:
 * - Responses never include moderation reasoning — only 'approved' or
 *   'pending_review'. Echoing verdict details would let a submitter probe
 *   the filter and reverse-engineer wording that slips through.
 * - Error responses are machine-readable codes about the CALLER'S input,
 *   never internal details; unexpected errors log server-side and return a
 *   generic 500.
 * - Raw IPs are neither stored nor logged (salted hash only), and message
 *   content is never logged.
 */
import { after } from 'next/server';
import { z } from 'zod';
import { embedPost } from '@/lib/embed-post';
import { moderateMessage } from '@/lib/moderation';
import { checkSubmitRateLimit, getClientIp, hashIp } from '@/lib/ratelimit';
import { supabaseAdmin } from '@/lib/supabase/server';
import { validateReelUrl } from '@/lib/url-allowlist';

/**
 * Remove control characters (C0/C1 ranges + DEL) except newline, and
 * normalize CRLF. Newlines stay because confessions are often multi-line;
 * everything else in those ranges is invisible-character mischief.
 */
function stripControlChars(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0009\u000B-\u001F\u007F-\u009F]/g, '')
    .trim();
}

/**
 * Names are single-line: strip ALL control characters (newlines become
 * spaces) and collapse runs of whitespace.
 */
function stripAllControlChars(text: string): string {
  return stripControlChars(text).replace(/\n/g, ' ').replace(/ {2,}/g, ' ').trim();
}

/** Strict: unknown keys are rejected, not ignored (CLAUDE.md §5.1). */
const submitBodySchema = z.strictObject({
  reelUrl: z.string().min(1).max(2048),
  recipientName: z
    .string()
    .max(200) // raw guard before cleaning; real limit enforced after
    .transform(stripAllControlChars)
    .pipe(z.string().min(1).max(20)),
  message: z
    .string()
    .max(2_000) // raw guard before cleaning; real limit enforced after
    .transform(stripControlChars)
    // Per spec, the 1–500 bound applies AFTER trimming/stripping.
    .pipe(z.string().min(1).max(500)),
});

export async function POST(request: Request): Promise<Response> {
  // ── 1. Parse & validate the body ─────────────────────────────────────────
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return Response.json({ error: 'invalid_body' }, { status: 400 });
  }

  const body = submitBodySchema.safeParse(rawBody);
  if (!body.success) {
    return Response.json({ error: 'invalid_body' }, { status: 400 });
  }

  // ── 2. Rate limit (per salted IP hash; fails open on Redis outage) ───────
  const ipHash = hashIp(getClientIp(request));
  const rate = await checkSubmitRateLimit(ipHash);
  if (!rate.allowed) {
    return Response.json(
      { error: 'rate_limited' },
      {
        status: 429,
        headers: { 'Retry-After': String(rate.retryAfterSeconds ?? 3600) },
      },
    );
  }

  // ── 3. URL allowlist validation ───────────────────────────────────────────
  const url = validateReelUrl(body.data.reelUrl);
  if (!url.ok) {
    // The reason code describes the caller's own input — safe to return,
    // and it lets the form show a useful hint.
    return Response.json({ error: 'invalid_url', reason: url.reason }, { status: 400 });
  }

  // ── 4. LLM moderation (never throws; failures come back as 'flagged') ────
  // The recipient name travels with the message so the classifier sees the
  // submission exactly as the feed would show it.
  const moderation = await moderateMessage({
    recipientName: body.data.recipientName,
    message: body.data.message,
  });

  // ── 5. Insert with the service-role client ───────────────────────────────
  const { data: inserted, error: insertError } = await supabaseAdmin
    .from('posts')
    .insert({
      reel_url: url.normalizedUrl,
      platform: url.platform,
      recipient_name: body.data.recipientName,
      message: body.data.message,
      status: moderation.status,
      moderation: moderation.record,
      submitted_ip_hash: ipHash,
    })
    .select('id')
    .single();

  if (insertError) {
    // Log the database failure (code only — no message content, no IPs);
    // the caller gets a generic error.
    console.error(`[submit] insert failed: ${insertError.code} ${insertError.message}`);
    return Response.json({ error: 'server_error' }, { status: 500 });
  }

  // Auto-approved posts get their search embedding AFTER the response is
  // sent (after() maps to waitUntil on Vercel) — the submitter never waits
  // on it, and a failure only means the backfill sweep embeds it later.
  if (moderation.status === 'approved') {
    const postId = inserted.id;
    after(() => embedPost(postId));
  }

  // 'flagged' is reported as pending review — the submitter learns nothing
  // about WHY it needs review (no moderation reasoning is ever echoed).
  return Response.json(
    { status: moderation.status === 'approved' ? 'approved' : 'pending_review' },
    { status: 200 },
  );
}
