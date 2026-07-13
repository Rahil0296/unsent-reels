/**
 * feed.ts — public feed queries: keyset pagination + hybrid search.
 *
 * What: Fetches pages of approved posts for the wall, newest first, using a
 * cursor (keyset) instead of OFFSET — page N+1 is "everything older than the
 * last post I saw", which stays correct and fast no matter how big the table
 * gets or how many posts land while someone is browsing. Search fuses two
 * legs run in parallel — lexical recipient-name matching (trigram, 0006)
 * and semantic embedding similarity (pgvector, 0007) — with reciprocal rank
 * fusion into one relevance-ranked page.
 *
 * Why the anon client: reads go through RLS, so a bug anywhere in feed code
 * cannot leak pending/flagged/rejected posts. The explicit status filter on
 * top is defense in depth (and required by column grants — see 0005).
 *
 * Security notes:
 * - The cursor is user-controlled input (it arrives in the URL), so it is
 *   validated strictly: base64url of "<ISO timestamp>|<uuid>", both parts
 *   schema-checked before touching the query.
 * - Cursor values are passed into PostgREST quoted, and the composite
 *   (created_at, id) ordering makes pagination a total order — no skipped or
 *   duplicated posts when two rows share a timestamp.
 * - The recipient search term is also user input (?q=); callers pass it
 *   through sanitizeSearchQuery first, and this module escapes LIKE
 *   wildcards before embedding it in the ilike pattern (see search-query.ts
 *   for why both steps exist). RLS still gates every read: search can only
 *   ever match approved rows.
 */
import 'server-only';
import { cache } from 'react';
import { z } from 'zod';
import { rrfFuse } from '@/lib/search-fusion';
import { escapeLikePattern } from '@/lib/search-query';
import { searchPostsSemantic } from '@/lib/semantic-search';
import { supabasePublic } from '@/lib/supabase/public';
import type { Database } from '@/lib/supabase/types';

export const PAGE_SIZE = 24;

/**
 * Rows each search leg contributes to fusion. Deeper than PAGE_SIZE so a
 * post ranked modestly in BOTH legs can accumulate enough fused score to
 * make the page even when neither leg alone would surface it.
 */
const HYBRID_LEG_SIZE = 50;

type PostRow = Database['public']['Tables']['posts']['Row'];

/** Exactly the columns the wall renders (and the columns anon may read). */
export type FeedPost = Pick<
  PostRow,
  'id' | 'created_at' | 'reel_url' | 'platform' | 'recipient_name' | 'message'
>;

export interface FeedPage {
  posts: FeedPost[];
  /** Cursor for the next (older) page, or null when this is the end. */
  nextCursor: string | null;
}

const cursorSchema = z.object({
  createdAt: z.iso.datetime({ offset: true }),
  id: z.uuid(),
});

export interface Cursor {
  createdAt: string;
  id: string;
}

/** Opaque, URL-safe cursor: base64url("createdAt|id"). */
function encodeCursor(post: FeedPost): string {
  return Buffer.from(`${post.created_at}|${post.id}`, 'utf8').toString('base64url');
}

/**
 * Decode and validate a cursor from a URL. Returns null for anything that
 * is not a well-formed (timestamp, uuid) pair — callers should 404.
 */
export function decodeCursor(raw: string): Cursor | null {
  let text: string;
  try {
    text = Buffer.from(raw, 'base64url').toString('utf8');
  } catch {
    return null;
  }
  const separator = text.indexOf('|');
  if (separator === -1) return null;
  const candidate = { createdAt: text.slice(0, separator), id: text.slice(separator + 1) };
  const parsed = cursorSchema.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}

export interface FeedQuery {
  /** Keyset cursor — fetch posts strictly older than this position. */
  cursor?: Cursor;
  /** Sanitized recipient-name search term (from sanitizeSearchQuery). */
  recipient?: string;
}

/**
 * Shared query shape for both getFeedPage and the lexical search leg:
 * approved posts, newest first, optional recipient filter and keyset cursor.
 */
function feedRowsQuery(recipient: string | undefined, cursor: Cursor | undefined, limit: number) {
  let query = supabasePublic
    .from('posts')
    .select('id, created_at, reel_url, platform, recipient_name, message')
    // RLS already hides everything but approved; filtering explicitly too is
    // defense in depth (CLAUDE.md §9).
    .eq('status', 'approved')
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(limit);

  if (recipient !== undefined && recipient !== '') {
    // Wildcards in the term are escaped so it matches literally; the %
    // anchors here are the only wildcards that reach Postgres.
    query = query.ilike('recipient_name', `%${escapeLikePattern(recipient)}%`);
  }

  if (cursor !== undefined) {
    // Keyset condition matching the (created_at desc, id desc) sort:
    // strictly older, OR same instant with a smaller id (tiebreaker).
    query = query.or(
      `created_at.lt."${cursor.createdAt}",and(created_at.eq."${cursor.createdAt}",id.lt."${cursor.id}")`,
    );
  }

  return query;
}

/**
 * Fetch one page of the wall, newest first. Pass no options for the newest
 * page; `recipient` narrows to posts whose recipient_name contains the term
 * (case-insensitive; served by the trigram index from migration 0006).
 * Fetches PAGE_SIZE + 1 rows: the extra row only signals "there is more".
 */
export async function getFeedPage({ cursor, recipient }: FeedQuery = {}): Promise<FeedPage> {
  const { data, error } = await feedRowsQuery(recipient, cursor, PAGE_SIZE + 1);
  if (error) {
    // Log the code for diagnosis; the page renders Next's error boundary.
    console.error(`[feed] query failed: ${error.code} ${error.message}`);
    throw new Error('feed query failed');
  }

  const posts = data.slice(0, PAGE_SIZE);
  const hasMore = data.length > PAGE_SIZE;
  return {
    posts,
    nextCursor: hasMore ? encodeCursor(posts[posts.length - 1]) : null,
  };
}

/**
 * One post by id, via the anon client — RLS makes unapproved ids read as
 * absent (null ⇒ 404), indistinguishable from ids that never existed.
 * Wrapped in React cache() so generateMetadata and the page share one
 * query per request.
 */
export const getPost = cache(async (id: string): Promise<FeedPost | null> => {
  const { data, error } = await supabasePublic
    .from('posts')
    .select('id, created_at, reel_url, platform, recipient_name, message')
    .eq('id', id)
    .maybeSingle();
  if (error) {
    console.error(`[feed] post query failed: ${error.code} ${error.message}`);
    throw new Error('post query failed');
  }
  return data;
});

/**
 * Hybrid search: one relevance-ranked page fusing the lexical and semantic
 * legs (run in parallel). Fused relevance has no stable sort column, so
 * hybrid results do not keyset-paginate — nextCursor is always null and the
 * page holds the PAGE_SIZE best matches.
 *
 * Degradation contract: the lexical leg is the backbone — if it fails, the
 * whole search errors (same as the wall). The semantic leg is best-effort —
 * null (rate-limited, Gemini down, cache+RPC trouble) quietly means
 * lexical-only results this request.
 */
export async function getHybridSearchPage(term: string, ipHash: string): Promise<FeedPage> {
  const [lexicalResult, semantic] = await Promise.all([
    feedRowsQuery(term, undefined, HYBRID_LEG_SIZE),
    searchPostsSemantic(term, ipHash, HYBRID_LEG_SIZE),
  ]);

  if (lexicalResult.error) {
    console.error(
      `[feed] lexical leg failed: ${lexicalResult.error.code} ${lexicalResult.error.message}`,
    );
    throw new Error('feed query failed');
  }

  const fused = rrfFuse([lexicalResult.data, semantic ?? []], (post) => post.id);
  return { posts: fused.slice(0, PAGE_SIZE), nextCursor: null };
}
