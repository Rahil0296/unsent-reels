# The Unsent Reels 

https://unsent-reels.vercel.app/

(Just wanted to build something I found cool.)
A public, anonymous wall of the messages people never sent — each one pinned to the
Instagram Reel that says it best. Visitors submit a Reel link, who the words were for,
and the words themselves. Every submission passes through an AI moderation pipeline
with human review as the fallback; only approved posts appear on the wall.

The wall is searchable two ways at once — literally (by recipient name) and by
feeling (semantic embedding similarity), fused into one ranking. Every post has a
permalink that ends with its **echoes**: the confessions nearest to it in meaning.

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
  A -->|"after() — post-response, best-effort"| E["Gemini embedding<br/>(768-dim → pgvector)"]
  A -->|"anon key + Row Level Security"| W["/ · the wall + search"]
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

### Hybrid search

One search box, two retrieval legs, fused:

```mermaid
flowchart LR
  Q["?q= (sanitized)"] --> S1["lexical leg<br/>recipient_name ILIKE<br/>(pg_trgm GIN index)"]
  Q --> C{"query vector<br/>in Redis?"}
  C -->|hit| V["768-dim unit vector"]
  C -->|"miss → rate limit 30/min"| G["Gemini embedContent<br/>(RETRIEVAL_QUERY)"] --> V
  V --> S2["semantic leg<br/>match_posts RPC<br/>(pgvector HNSW, RLS)"]
  S1 --> F["reciprocal rank fusion<br/>(k = 60)"]
  S2 --> F
  F --> P["top 24, relevance-ranked"]
```

- **Embeddings**: `gemini-embedding-001` at 768 dimensions (pgvector's HNSW index
  caps at 2000 dims, and the model's MRL training makes truncation
  quality-preserving), renormalized to unit length. Documents embed as
  `RETRIEVAL_DOCUMENT` at approval time — after the HTTP response, via `after()` —
  and search terms as `RETRIEVAL_QUERY`, so all embedding cost sits off the request
  path except one query embedding per _novel_ search.
- **The vector index is partial** (`WHERE status = 'approved'`): unapproved posts are
  not merely filtered out of results — they are absent from the search graph itself.
  The similarity functions are `SECURITY INVOKER`, so Row Level Security applies
  inside them; a pending post's embedding cannot be reached even by an exact-match
  query vector.
- **Fusion** is reciprocal rank fusion over both legs (`score = Σ 1/(60 + rank)`),
  computed in tested TypeScript rather than SQL. A post matching both legs
  outranks a post that tops either one alone.
- **Degradation ladder**: Redis down → embed anyway; rate-limited or Gemini down →
  lexical-only results; embedding missing on a post → invisible to the semantic leg
  until the backfill sweep (`npm run backfill:embeddings`) picks it up. Search never
  errors because an enhancement failed, and no moderation or publication decision
  ever depends on an embedding existing.
- **Echoes** (on each post's permalink) reuse the same index post-to-post. A
  neighbor only renders as an echo below a cosine-distance ceiling of 0.15 —
  calibrated against live measurements, where same-theme confessions score
  0.06–0.09 and unrelated ones 0.22+. Post-to-post distances run far tighter than
  query-to-post distances (different task-type projections), which is why this
  threshold is not reused for search.

### Data access

Two database clients with different trust levels:

| Client                | Key              | Used for                       | Constraints                                                                        |
| --------------------- | ---------------- | ------------------------------ | ---------------------------------------------------------------------------------- |
| `lib/supabase/public` | publishable/anon | the feed, search, echoes       | Row Level Security: only `approved` rows exist; column grants hide moderation data |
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

Next.js 16 (App Router, TypeScript strict) · Tailwind CSS 4 · Supabase Postgres
(pgvector + pg_trgm) · Google Gemini (`@google/genai`) · Upstash Redis
(`@upstash/ratelimit` + embedding cache) · Zod 4 · Vitest · deployed on Vercel.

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
| `GEMINI_API_KEY`                | **never**          | Google AI Studio key for moderation + embedding calls            |
| `UPSTASH_REDIS_REST_URL`        | **never**          | Upstash Redis REST endpoint (rate limits, embedding cache)       |
| `UPSTASH_REDIS_REST_TOKEN`      | **never**          | Upstash Redis REST token                                         |
| `ADMIN_PASSWORD`                | **never**          | admin login secret, min 32 chars                                 |
| `SESSION_SECRET`                | **never**          | HMAC key signing the admin session cookie, min 32 chars          |
| `IP_HASH_SALT`                  | **never**          | salt for IP hashing, min 32 chars                                |

This project uses Supabase's current API key format (`sb_publishable_…` /
`sb_secret_…`); legacy JWT-style keys also work with the same variable names.

## Supabase setup

1. Create a project at [supabase.com](https://supabase.com).
2. Open **SQL Editor** and run each file in `supabase/migrations/` **in numeric
   order** (`0001` → `0007`). They create the `posts` table, enable Row Level
   Security, apply least-privilege grants, install the `pg_trgm` and `vector`
   extensions, and add the two search indexes; each file documents what it does
   and why.
3. Copy the project URL, publishable key, and secret key from **Project Settings →
   API Keys** into `.env.local`.
4. If the table already holds approved posts from before migration 0007, run
   `npm run backfill:embeddings` once so they become semantically searchable.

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
- **Semantic search always returns the nearest posts.** k-NN retrieval has no notion
  of "no results" — a nonsense query returns the least-distant posts, closest first.
  Ranking (and the "closest matches" label) is the product; the strict distance
  ceiling applies only to echoes, which affirmatively claim similarity.
- **Search results don't paginate.** Fused relevance has no stable cursor column;
  a search shows its 24 best matches. The un-searched wall keyset-paginates as
  before.

## Scripts

| Command                       | What it does                                                   |
| ----------------------------- | -------------------------------------------------------------- |
| `npm run dev`                 | dev server                                                     |
| `npm run build`               | production build (type-checks everything)                      |
| `npm start`                   | serve the production build                                     |
| `npm test`                    | Vitest suite (URL allowlist, moderation rule, embeddings, RRF) |
| `npm run lint`                | ESLint, zero warnings allowed                                  |
| `npm run format`              | Prettier write                                                 |
| `npm run format:check`        | Prettier check (CI-friendly)                                   |
| `npm run backfill:embeddings` | embed approved posts that have no vector yet (safe to re-run)  |
