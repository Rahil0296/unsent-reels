-- ============================================================================
-- 0002_grants.sql — explicit table privileges for the API roles
--
-- How to run: Supabase dashboard → SQL Editor → paste this file → Run.
--
-- Why this exists: newer Supabase projects no longer grant table privileges
-- to the API roles automatically when a table is created — access must be
-- granted explicitly (verified: without this, even the service key gets
-- "42501 permission denied for table posts"). This is defense-friendly:
-- privileges below are the exact minimum each role needs.
--
-- Remember: a read/write must pass BOTH layers — these SQL grants AND a Row
-- Level Security policy. anon gets SELECT here, but RLS (0001) still hides
-- every row that is not status = 'approved'.
-- ============================================================================

-- Public feed reads: SELECT only. No INSERT/UPDATE/DELETE — anon writes stay
-- impossible at both the grant layer and the RLS layer.
grant select on public.posts to anon;

-- Server-side routes (service key): full data access. service_role also has
-- BYPASSRLS, so no policies are needed for it.
grant select, insert, update, delete on public.posts to service_role;

-- Note: no grants for `authenticated` — this app has no signed-in visitors.
