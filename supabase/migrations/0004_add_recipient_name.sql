-- ============================================================================
-- 0004_add_recipient_name.sql — who the unsent words were for
--
-- How to run: Supabase dashboard → SQL Editor → paste this file → Run.
--
-- Adds a required recipient name to every post ("To: …"). The application
-- trims and strips control characters before insert; the CHECK here is the
-- database's own guarantee that the 1–20 bound holds even if app code
-- regresses. NOT NULL without a default is safe because the table is empty
-- at migration time (any future backfill would need a DEFAULT clause).
-- ============================================================================

alter table public.posts
  add column recipient_name text not null
  check (char_length(recipient_name) between 1 and 20);
