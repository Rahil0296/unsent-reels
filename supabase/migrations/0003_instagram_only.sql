-- ============================================================================
-- 0003_instagram_only.sql — restrict platform to Instagram Reels only
--
-- How to run: Supabase dashboard → SQL Editor → paste this file → Run.
--
-- Owner decision: the site accepts Instagram Reels links exclusively.
-- The application allowlist (src/lib/url-allowlist.ts) and the Platform type
-- were narrowed in the same change; this keeps the database constraint in
-- lockstep so no code regression could ever store another platform.
-- ============================================================================

-- Remove any rows from the wider era first: adding a CHECK validates existing
-- rows, so legacy tiktok/youtube rows (none are expected — the table was
-- empty at migration time) would otherwise block the constraint.
delete from public.posts where platform <> 'instagram';

-- Replace the original three-platform CHECK from 0001 with instagram-only.
-- (posts_platform_check is the auto-generated name of the column constraint.)
alter table public.posts drop constraint posts_platform_check;
alter table public.posts add constraint posts_platform_check
  check (platform = 'instagram');
