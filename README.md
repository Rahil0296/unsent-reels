# The Unsent Reels

A public, anonymous wall of the messages people never sent — each one pinned to the
Instagram Reel that says it best. Visitors submit a Reel link, who the words were for,
and the words themselves. Every submission passes through an AI moderation pipeline
with human review as the fallback; only approved posts appear on the wall.

## How it works

```mermaid
flowchart TD
  V[Visitor] -->|"POST /api/submit"| Z["1 · Zod validation<br/>(strict schema, control chars stripped)"]
  Z --> R["2 · Rate limit<br/>(5/hour per salted IP hash — Upstash)"]
  R --> U["3 · URL allowlist<br/>(instagram.com /reel/{id} only)"]
  U --> M["4 · Gemini classification<br/>(structured JSON output)"]
  M -->|"approve + [clean] + confidence ≥ 0.8"| A[("posts · approved")]
  M -->|"anything else, or any error"| F[("posts · flagged")]
  F --> Q["/admin review queue"]
  Q -->|approve / reject| A
  A -->|"anon key + Row Level Security"| W["/ · the wall (ISR, 60s)"]
```

The ordering inside `/api/submit` is cost-based defense: each step is more expensive
than the one before it, so malformed or abusive requests are shed as early and as
cheaply as possible, and the LLM quota is only spent on requests that already passed
every other gate.

### Moderation

- Submissions are classified by Gemini (`gemini-3.5-flash`) using structured JSON
  output constrained by a response schema.
- The model is an advisor, not a judge: the publish decision is made in code. A post
  publishes only when the verdict is `approve`, the categories are exactly `["clean"]`,
  and confidence is ≥ 0.8. Everything else — including every failure mode (timeout,
  API error, malformed output) — lands in the human review queue. Nothing is ever
  auto-published on an error path.
- Prompt-injection hardening: user content travels between random per-request nonce
  boundaries and is declared data-to-classify, never instructions; the model's own
  output is treated as untrusted and strictly schema-validated.
- The full moderation record is stored on each post for auditability, and human
  decisions are stamped on top of it rather than replacing it.

### Data access

Two database clients with different trust levels:

| Client                | Key              | Used for                       | Constraints                                                                        |
| --------------------- | ---------------- | ------------------------------ | ---------------------------------------------------------------------------------- |
| `lib/supabase/public` | publishable/anon | the public feed                | Row Level Security: only `approved` rows exist; column grants hide moderation data |
| `lib/supabase/server` | secret/service   | server routes (writes, review) | `server-only` import — cannot be bundled client-side                               |

RLS is enforced by Postgres itself, so a bug in feed code cannot leak unapproved
posts, and column-level grants keep `moderation` and `submitted_ip_hash` unreadable
even on approved rows. All writes flow through server route handlers.

### Privacy

Raw IP addresses are never stored or logged. Rate limiting and abuse correlation use
`SHA-256(ip + IP_HASH_SALT)`; the salt keeps the hash from being reversed with a
rainbow table of the address space. Server logs carry error codes only — never
message content, never credentials, never addresses.

## Tech stack

Next.js 16 (App Router, TypeScript strict) · Tailwind CSS 4 · Supabase Postgres ·
Google Gemini (`@google/genai`) · Upstash Redis (`@upstash/ratelimit`) · Zod 4 ·
Vitest · deployed on Vercel.

## Local setup

Requires Node.js 20.9+.

```bash
git clone https://github.com/Rahil0296/unsent-reels.git
cd unsent-reels
npm install
cp .env.example .env.local   # then fill in every value (see below)
npm run dev
```

The app validates all environment variables at startup and refuses to build or boot
if any are missing or malformed, listing the offending names.

## Environment variables

Generate each secret with `openssl rand -base64 32`.

| Variable                        | Exposed to browser | Purpose                                                          |
| ------------------------------- | ------------------ | ---------------------------------------------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`      | safe               | Supabase project URL                                             |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | safe               | publishable key (`sb_publishable_…`); RLS restricts what it sees |
| `SUPABASE_SERVICE_ROLE_KEY`     | **never**          | secret key (`sb_secret_…`); bypasses RLS, server-only            |
| `GEMINI_API_KEY`                | **never**          | Google AI Studio key for moderation calls                        |
| `UPSTASH_REDIS_REST_URL`        | **never**          | Upstash Redis REST endpoint (rate limiting)                      |
| `UPSTASH_REDIS_REST_TOKEN`      | **never**          | Upstash Redis REST token                                         |
| `ADMIN_PASSWORD`                | **never**          | admin login secret, min 32 chars                                 |
| `SESSION_SECRET`                | **never**          | HMAC key signing the admin session cookie, min 32 chars          |
| `IP_HASH_SALT`                  | **never**          | salt for IP hashing, min 32 chars                                |

This project uses Supabase's current API key format (`sb_publishable_…` /
`sb_secret_…`); legacy JWT-style keys also work with the same variable names.

## Supabase setup

1. Create a project at [supabase.com](https://supabase.com).
2. Open **SQL Editor** and run each file in `supabase/migrations/` **in numeric
   order** (`0001` → `0006`). They create the `posts` table, enable Row Level
   Security, apply least-privilege grants, and add the trigram index behind
   name search; each file documents what it does and why.
3. Copy the project URL, publishable key, and secret key from **Project Settings →
   API Keys** into `.env.local`.

## Deploying to Vercel

1. Push the repository to GitHub.
2. In Vercel: **Add New → Project**, import the repo (framework auto-detects).
3. Add every variable from the table above under **Project → Settings → Environment
   Variables** — never commit real values.
4. Deploy. Migrations are applied manually in Supabase (step above), not by the app.

## Admin

The review queue lives at `/admin` (single admin, password login). Sessions are
HMAC-signed cookies — `httpOnly`, `secure`, `sameSite=strict`, 24 h expiry — and
login attempts are rate limited to 5 per 15 minutes per IP hash. Rotating
`SESSION_SECRET` invalidates all outstanding sessions immediately.

## Security posture

- Strict security headers on every route: CSP (no `unsafe-eval` in production;
  `unsafe-inline` is required by App Router hydration on cached pages and is
  documented in `next.config.ts`), `X-Content-Type-Options: nosniff`,
  `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY` +
  `frame-ancestors 'none'`, minimal `Permissions-Policy`, two-year HSTS.
- Every external input crosses a Zod schema; unknown body keys are rejected.
- API errors are generic machine-readable codes; moderation reasoning is never echoed
  to submitters (prevents probing the filter).
- Submitted URLs must be `https://`, exactly match the hostname allowlist, and match
  an anchored `/reel/{id}` path; query strings and fragments are stripped before
  storage. URLs with embedded credentials or explicit ports are rejected.
- No `dangerouslySetInnerHTML`, `eval`, or dynamic `Function` anywhere; user content
  renders through React's default escaping.
- The server never fetches a URL a client supplied.

## Known limitations

- **Instagram Reels only.** The allowlist, database constraint, and UI accept
  `instagram.com/reel/{id}` links exclusively.
- **Static preview cards.** Instagram's oEmbed endpoint requires a Meta app token,
  so cards render as branded typography (recipient, message, link) rather than
  fetched thumbnails. A consequence worth having: the app makes no third-party
  requests at render time at all.
- **Rate limiting fails open.** If Upstash is unreachable, submissions proceed (the
  outage is logged). A Redis outage shouldn't take the site down — moderation and
  the review queue still gate every post.
- **Stateless admin sessions.** Logout clears the cookie; a captured token remains
  valid until its 24 h expiry unless `SESSION_SECRET` is rotated.

## Scripts

| Command                | What it does                                  |
| ---------------------- | --------------------------------------------- |
| `npm run dev`          | dev server                                    |
| `npm run build`        | production build (type-checks everything)     |
| `npm start`            | serve the production build                    |
| `npm test`             | Vitest suite (URL allowlist, moderation rule) |
| `npm run lint`         | ESLint, zero warnings allowed                 |
| `npm run format`       | Prettier write                                |
| `npm run format:check` | Prettier check (CI-friendly)                  |
