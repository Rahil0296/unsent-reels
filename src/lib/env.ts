/**
 * env.ts — Zod-validated environment loading.
 *
 * What: Parses and validates every environment variable the app needs, once,
 * at module load. Exports a single typed `env` object the rest of the server
 * code imports instead of touching `process.env` directly.
 *
 * Why: A missing or malformed variable should crash the build/boot immediately
 * with a clear message — not surface later as a cryptic runtime error (or
 * worse, as a security hole like an empty HMAC secret).
 *
 * Security notes:
 * - `import 'server-only'` makes any accidental import from a Client Component
 *   a build-time error, so secrets can never leak into the browser bundle.
 * - Error messages list variable NAMES and what is wrong with them — never
 *   their values.
 * - Supabase note: this project uses the new-format Supabase API keys
 *   (`sb_publishable_...` / `sb_secret_...`). They are drop-in compatible with
 *   supabase-js, so we validate shape loosely enough to accept both the new
 *   format and legacy JWT keys.
 */
import 'server-only';
import { z } from 'zod';

const envSchema = z.object({
  // Supabase project URL — safe to expose (NEXT_PUBLIC_), RLS is the guard.
  NEXT_PUBLIC_SUPABASE_URL: z.url({ error: 'must be a valid URL' }),

  // Publishable/anon key — safe to expose; RLS restricts what it can read.
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(20, { error: 'looks too short to be a key' }),

  // Secret/service-role key — bypasses RLS. Server-only, never NEXT_PUBLIC_.
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(20, { error: 'looks too short to be a key' }),

  // Google AI Studio key for Gemini moderation calls. Server-only.
  GEMINI_API_KEY: z.string().min(10, { error: 'looks too short to be a key' }),

  // Upstash Redis REST credentials for rate limiting. Server-only.
  UPSTASH_REDIS_REST_URL: z.url({ error: 'must be a valid URL' }),
  UPSTASH_REDIS_REST_TOKEN: z.string().min(10, { error: 'looks too short to be a token' }),

  // Admin shared secret. 32+ chars enforced here so a weak password can't
  // even boot the app. Generate with: openssl rand -base64 32
  ADMIN_PASSWORD: z.string().min(32, { error: 'must be at least 32 characters' }),

  // HMAC key for signing the admin session cookie.
  SESSION_SECRET: z.string().min(32, { error: 'must be at least 32 characters' }),

  // Salt mixed into SHA-256(ip) so raw IPs are never stored and hashes
  // can't be reversed with a public rainbow table.
  IP_HASH_SALT: z.string().min(32, { error: 'must be at least 32 characters' }),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  // List each offending variable by name only — values must never be printed.
  const details = parsed.error.issues
    .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
    .join('\n');
  throw new Error(
    `Invalid or missing environment variables:\n${details}\n` +
      'See .env.example for the full list and how to generate secrets.',
  );
}

/** Validated, typed environment. The only sanctioned way to read config. */
export const env = parsed.data;
