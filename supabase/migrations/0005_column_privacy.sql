-- ============================================================================
-- 0005_column_privacy.sql — column-level privacy for public reads
--
-- How to run: Supabase dashboard → SQL Editor → paste this file → Run.
--
-- Why: RLS filters ROWS (anon sees only approved posts) but not COLUMNS.
-- With the whole-table SELECT grant from 0002, anyone holding the public
-- key could read `moderation` (classifier confidence — useful for probing
-- the filter) and `submitted_ip_hash` off approved rows via the REST API.
-- Postgres supports column-level grants: replace the table-wide grant with
-- exactly the columns the public feed renders.
-- ============================================================================

revoke select on public.posts from anon;

-- `status` stays granted because the feed query filters on it explicitly
-- (defense in depth per the spec) and a WHERE clause requires SELECT
-- privilege on the referenced column. It leaks nothing: RLS guarantees anon
-- only ever sees rows where status = 'approved'.
-- `moderation`, `submitted_ip_hash`, and `preview` are NOT granted.
grant select (id, created_at, reel_url, platform, recipient_name, message, status)
  on public.posts to anon;
