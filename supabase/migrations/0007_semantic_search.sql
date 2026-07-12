-- ============================================================================
-- 0007_semantic_search.sql — pgvector column, HNSW index, search functions
--
-- How to run: Supabase dashboard → SQL Editor → paste this file → Run.
--
-- Adds the storage and query surface for semantic search:
--   1. a nullable 768-dim embedding column on posts,
--   2. a partial HNSW index over approved posts,
--   3. two SQL functions (match_posts, post_echoes) exposed through
--      PostgREST as RPC — needed because PostgREST cannot express
--      "ORDER BY embedding <=> $query" through its filter syntax.
--
-- Design notes:
-- - The column is NULLABLE by design: embedding is an enhancement, never a
--   gate. A post must never fail to publish because the embedding call
--   failed; a null simply means "invisible to the semantic leg until the
--   backfill sweep catches it".
-- - 768 dimensions (not the model's 3072 default): pgvector's HNSW index
--   only supports up to 2000 dims on the vector type, and the embedding
--   model is MRL-trained so truncation is quality-preserving. The app
--   requests 768 directly and renormalizes to unit length.
-- - The index is PARTIAL on status = 'approved': only approved rows are
--   ever searched, and keeping unapproved rows out of the graph sidesteps
--   HNSW post-filtering (an index that contains rejected posts would
--   return k neighbors BEFORE the status filter drops some, leaving
--   results short). pgvector skips NULL embeddings automatically.
-- ============================================================================

create extension if not exists vector with schema extensions;

alter table public.posts
  add column embedding extensions.vector(768);

create index posts_embedding_hnsw_idx
  on public.posts
  using hnsw (embedding extensions.vector_cosine_ops)
  where status = 'approved';

-- ----------------------------------------------------------------------------
-- Column grant for anon (extends 0005's column-level grant list).
--
-- Why anon may read embedding: the functions below are SECURITY INVOKER so
-- RLS keeps applying (this project's core read defense) — but invoker
-- semantics also mean the calling role needs SELECT on every referenced
-- column, including embedding in the ORDER BY. Risk assessment: RLS still
-- row-gates to approved posts only, and an approved post's embedding is
-- derivable from its already-public text — nothing new is exposed. The
-- alternative (SECURITY DEFINER) would avoid this grant by bypassing RLS,
-- which this codebase treats as non-negotiable.
-- ----------------------------------------------------------------------------

grant select (embedding) on public.posts to anon;

-- ----------------------------------------------------------------------------
-- match_posts: k-nearest approved posts to a query embedding.
--
-- SECURITY INVOKER + empty search_path (all references schema-qualified):
-- runs with the caller's privileges, so anon calls see only what RLS and
-- the column grants allow. The explicit status filter is defense in depth
-- on top of RLS (house style), and it also lets the planner use the
-- partial HNSW index. match_count is clamped server-side — a caller can
-- never turn this into a bulk-export endpoint.
-- ----------------------------------------------------------------------------

create or replace function public.match_posts(
  query_embedding extensions.vector(768),
  match_count integer
)
returns table (
  id uuid,
  created_at timestamptz,
  reel_url text,
  platform text,
  recipient_name text,
  message text,
  distance double precision
)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    p.id,
    p.created_at,
    p.reel_url,
    p.platform,
    p.recipient_name,
    p.message,
    (p.embedding operator(extensions.<=>) query_embedding)::double precision as distance
  from public.posts p
  where p.status = 'approved'
    and p.embedding is not null
  order by p.embedding operator(extensions.<=>) query_embedding
  limit least(greatest(match_count, 1), 100);
$$;

-- ----------------------------------------------------------------------------
-- post_echoes: k-nearest approved posts to an EXISTING post ("echoes").
--
-- The source embedding comes from a subquery that is itself RLS-gated
-- (invoker semantics), so anon can only request echoes OF an approved
-- post — an unapproved source id yields zero rows, correct by
-- construction. The source row is excluded from its own results.
-- ----------------------------------------------------------------------------

create or replace function public.post_echoes(
  source_id uuid,
  match_count integer
)
returns table (
  id uuid,
  created_at timestamptz,
  reel_url text,
  platform text,
  recipient_name text,
  message text,
  distance double precision
)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    p.id,
    p.created_at,
    p.reel_url,
    p.platform,
    p.recipient_name,
    p.message,
    (p.embedding operator(extensions.<=>) source.embedding)::double precision as distance
  from public.posts p
  cross join (
    select embedding
    from public.posts
    where id = source_id
      and embedding is not null
  ) as source
  where p.status = 'approved'
    and p.embedding is not null
    and p.id <> source_id
  order by p.embedding operator(extensions.<=>) source.embedding
  limit least(greatest(match_count, 1), 12);
$$;

-- ----------------------------------------------------------------------------
-- Function privileges: Postgres grants EXECUTE to PUBLIC by default on new
-- functions — revoke that, then grant exactly the roles that need it
-- (least privilege, same posture as 0002/0005).
-- ----------------------------------------------------------------------------

revoke execute on function public.match_posts(extensions.vector, integer) from public;
revoke execute on function public.post_echoes(uuid, integer) from public;

grant execute on function public.match_posts(extensions.vector, integer) to anon, service_role;
grant execute on function public.post_echoes(uuid, integer) to anon, service_role;
