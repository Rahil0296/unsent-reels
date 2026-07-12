-- ============================================================================
-- 0006_search_index.sql — trigram GIN index for recipient-name search
--
-- How to run: Supabase dashboard → SQL Editor → paste this file → Run.
--
-- The public feed's name search runs `recipient_name ilike '%term%'`. The
-- leading wildcard makes a btree index useless (there is no prefix to anchor
-- the scan), so without help the query degrades to a full table scan as the
-- table grows. pg_trgm decomposes text into 3-character "trigrams"; a GIN
-- index over those lets Postgres answer substring/ILIKE matches by trigram
-- lookup instead of scanning every row.
--
-- Notes:
-- - Supabase installs extensions into the `extensions` schema, hence the
--   schema-qualified operator class below.
-- - Search terms shorter than 3 characters yield no usable trigrams; the
--   planner falls back to a scan for those. Accepted: recipient_name is at
--   most 20 chars, so even a scan compares tiny strings.
-- - The index covers ALL rows (not just approved) so any future admin-side
--   search benefits too; the feed query still filters status explicitly and
--   RLS still gates what anon can read — the index changes nothing about
--   visibility, only speed.
-- ============================================================================

create extension if not exists pg_trgm with schema extensions;

create index posts_recipient_name_trgm_idx
  on public.posts
  using gin (recipient_name extensions.gin_trgm_ops);
