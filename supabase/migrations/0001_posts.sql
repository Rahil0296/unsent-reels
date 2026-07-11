-- ============================================================================
-- 0001_posts.sql — posts table, feed index, and Row Level Security
--
-- How to run: Supabase dashboard → SQL Editor → paste this file → Run.
-- Migrations are numbered; run them in order.
-- ============================================================================

create table public.posts (
  -- Random UUIDs (not sequential integers) so post IDs cannot be enumerated
  -- by outsiders walking /1, /2, /3...
  id uuid primary key default gen_random_uuid(),

  created_at timestamptz not null default now(),

  -- The submitted link, already normalized and allowlist-validated by the
  -- application (src/lib/url-allowlist.ts). The https check here is defense
  -- in depth: the database refuses bad data even if app code regresses.
  reel_url text not null check (reel_url like 'https://%'),

  -- Derived server-side from the URL hostname — never client-supplied.
  platform text not null check (platform in ('instagram', 'tiktok', 'youtube')),

  -- The confession/caption. Length is enforced both here and in Zod at the
  -- API boundary; the database constraint is the last line of defense.
  message text not null check (char_length(message) between 1 and 500),

  -- Moderation state machine: pending → approved | rejected | flagged.
  -- 'flagged' = the AI classifier raised concerns → human review queue.
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected', 'flagged')),

  -- Full AI moderation output, stored verbatim for auditability:
  -- { verdict, categories, confidence, model, reviewed_by_human }
  moderation jsonb,

  -- Cached oEmbed/OG metadata so the feed never fans out network calls:
  -- { title, thumbnail_url, author_name }
  preview jsonb,

  -- SHA-256(ip + server salt). Raw IPs are never stored anywhere — the hash
  -- exists only to correlate abuse (rate limiting, ban lists) without being
  -- reversible via public rainbow tables.
  submitted_ip_hash text
);

-- The public feed always asks one question: "approved posts, newest first,
-- after this cursor". This composite index answers it with a pure index scan.
create index posts_feed_idx on public.posts (status, created_at desc);

-- ============================================================================
-- Row Level Security
--
-- With RLS enabled, every query arriving through Supabase's API is filtered
-- by policies. No matching policy = the row does not exist for that role.
-- The service-role key bypasses RLS entirely and is used ONLY inside
-- server-side route handlers (src/lib/supabase/server.ts).
-- ============================================================================

alter table public.posts enable row level security;

-- POLICY: the public (anon key) may SELECT only approved posts.
-- `using (...)` is a row filter applied to every read — pending, flagged and
-- rejected rows are invisible to the anon role, even if a client hand-crafts
-- a query asking for them.
create policy "anon can read approved posts"
  on public.posts
  for select
  to anon
  using (status = 'approved');

-- No INSERT/UPDATE/DELETE policies are created for anon or authenticated:
-- under RLS, the absence of a policy is a deny. All writes flow through
-- server routes using the service-role key.

-- Defense in depth: revoke write privileges at the SQL grant level too, so
-- even a mistakenly permissive future policy could not re-enable public
-- writes (a write must pass BOTH the grant and a policy).
revoke insert, update, delete on public.posts from anon, authenticated;
