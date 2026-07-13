/**
 * semantic-search.ts — the semantic leg of hybrid search.
 *
 * What: turns a sanitized search term into posts ranked by embedding
 * similarity: Redis cache → rate limit → Gemini query embedding → the
 * match_posts RPC (migration 0007) through the ANON client, so RLS gates
 * every row exactly like the rest of the public feed.
 *
 * Cost design (the whole point of this module's shape):
 * - Query embeddings are cached in Redis for 24h keyed by a hash of the
 *   lowercased term — popular searches cost zero Gemini calls after the
 *   first. Vectors are stored as base64 Float32 (~4 KB), not JSON floats.
 * - Only cache MISSES are rate-limited (30/min per IP hash): a cache hit
 *   spends no quota, so it stays free.
 *
 * Security notes:
 * - Fail-degraded, never fail-broken: every failure path (Redis down,
 *   rate-limited, Gemini error, RPC error) returns null, which the caller
 *   treats as "lexical-only search this time". Search never 500s because
 *   an enhancement layer hiccuped.
 * - Cache content is validated on read (length, finiteness) — a corrupted
 *   or truncated entry is treated as a miss, not trusted.
 * - The RPC runs as anon (SECURITY INVOKER): only approved rows can match,
 *   enforced by RLS + the function's own status filter, not by this code.
 */
import 'server-only';
import { createHash } from 'node:crypto';
import { EMBEDDING_DIM, embedQuery } from '@/lib/embeddings';
import { checkSearchRateLimit } from '@/lib/ratelimit';
import { redis } from '@/lib/redis';
import { supabasePublic } from '@/lib/supabase/public';
import type { FeedPost } from '@/lib/feed';

/** Query vectors are tiny (~4 KB); a day of reuse costs nothing. */
const CACHE_TTL_SECONDS = 60 * 60 * 24;

/** Key by hash (fixed length, no user text in Redis keys). */
function cacheKey(term: string): string {
  return `emb:q:${createHash('sha256').update(term).digest('hex')}`;
}

/** base64(Float32) — 4 bytes/dim instead of ~20 chars/dim as JSON. */
function encodeVector(vector: number[]): string {
  return Buffer.from(new Float32Array(vector).buffer).toString('base64');
}

/** Strict decode: anything but exactly 768 finite floats is a cache miss. */
function decodeVector(payload: string): number[] | null {
  const bytes = Buffer.from(payload, 'base64');
  if (bytes.byteLength !== EMBEDDING_DIM * 4) return null;
  const values = Array.from(new Float32Array(bytes.buffer, bytes.byteOffset, EMBEDDING_DIM));
  return values.every(Number.isFinite) ? values : null;
}

/**
 * Cache-first query embedding. Null means "no semantic leg this request"
 * (rate-limited or embedding failure) — callers degrade to lexical.
 */
async function getQueryEmbedding(term: string, ipHash: string): Promise<number[] | null> {
  const key = cacheKey(term);

  try {
    const cached = await redis.get(key);
    // The client auto-deserializes JSON-looking values; only a plain string
    // can be one of our base64 payloads.
    if (typeof cached === 'string') {
      const vector = decodeVector(cached);
      if (vector !== null) return vector;
    }
  } catch (error: unknown) {
    // Cache down ⇒ proceed to embed (the rate limiter below still guards
    // quota); never let Redis break search.
    console.error(
      '[semantic-search] cache read failed:',
      error instanceof Error ? error.message : 'unknown error',
    );
  }

  // Only cache misses spend quota, so only cache misses are limited.
  const limit = await checkSearchRateLimit(ipHash);
  if (!limit.allowed) {
    console.warn('[semantic-search] rate limited — degrading to lexical');
    return null;
  }

  const vector = await embedQuery(term);
  if (vector === null) return null; // cause already logged by embeddings.ts

  try {
    await redis.set(key, encodeVector(vector), { ex: CACHE_TTL_SECONDS });
  } catch {
    // Best-effort cache write; the vector is still good for this request.
  }
  return vector;
}

/**
 * The semantic leg: up to `count` approved posts nearest to the term,
 * best first. Null (not []) signals "leg unavailable" so the caller can
 * distinguish degradation from a genuine zero-match.
 */
export async function searchPostsSemantic(
  term: string,
  ipHash: string,
  count: number,
): Promise<FeedPost[] | null> {
  // Lowercased so "Mom" and "mom" share a cache entry and an embedding —
  // coherent with the lexical leg, which is case-insensitive (ilike).
  const vector = await getQueryEmbedding(term.toLowerCase(), ipHash);
  if (vector === null) return null;

  const { data, error } = await supabasePublic.rpc('match_posts', {
    query_embedding: vector,
    match_count: count,
  });
  if (error) {
    console.error(`[semantic-search] match_posts failed: ${error.code} ${error.message}`);
    return null;
  }

  // Drop `distance` — the feed renders FeedPost, and fusion ranks by
  // position, not score.
  return data.map((row) => ({
    id: row.id,
    created_at: row.created_at,
    reel_url: row.reel_url,
    platform: row.platform,
    recipient_name: row.recipient_name,
    message: row.message,
  }));
}

/** Echoes shown per post. */
export const ECHOES_COUNT = 3;

/**
 * Only neighbors at least this close count as echoes. Search shows the
 * nearest whatever the distance (ranking is the product there), but an
 * echo CLAIMS similarity — weak neighbors are dropped, not shown.
 *
 * Calibrated live (see DECISIONS.md), and note the scale: post-to-post
 * distances run far tighter than query-to-post. Measured same-theme
 * confessions land at 0.06–0.09 cosine distance; unrelated posts at 0.22+.
 * 0.15 sits in the middle of that gap.
 */
export const ECHOES_MAX_DISTANCE = 0.15;

/**
 * Up to ECHOES_COUNT posts nearest in meaning to an existing post. Echoes
 * are decoration: every failure degrades to [] (strip simply not rendered),
 * and a post with no embedding has no echoes by definition (the RPC's
 * RLS-gated source lookup returns zero rows).
 */
export async function getEchoes(postId: string): Promise<FeedPost[]> {
  const { data, error } = await supabasePublic.rpc('post_echoes', {
    source_id: postId,
    match_count: ECHOES_COUNT,
  });
  if (error) {
    console.error(`[semantic-search] post_echoes failed: ${error.code} ${error.message}`);
    return [];
  }
  return data
    .filter((row) => row.distance <= ECHOES_MAX_DISTANCE)
    .map((row) => ({
      id: row.id,
      created_at: row.created_at,
      reel_url: row.reel_url,
      platform: row.platform,
      recipient_name: row.recipient_name,
      message: row.message,
    }));
}
