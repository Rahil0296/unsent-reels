/**
 * feed.ts — public feed queries with keyset pagination.
 *
 * What: Fetches pages of approved posts for the wall, newest first, using a
 * cursor (keyset) instead of OFFSET — page N+1 is "everything older than the
 * last post I saw", which stays correct and fast no matter how big the table
 * gets or how many posts land while someone is browsing.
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
 */
import 'server-only';
import { z } from 'zod';
import { supabasePublic } from '@/lib/supabase/public';
import type { Database } from '@/lib/supabase/types';

export const PAGE_SIZE = 24;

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

interface Cursor {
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

/**
 * Fetch one page of the wall. Pass no cursor for the newest page.
 * Fetches PAGE_SIZE + 1 rows: the extra row only signals "there is more".
 */
export async function getFeedPage(cursor?: Cursor): Promise<FeedPage> {
  let query = supabasePublic
    .from('posts')
    .select('id, created_at, reel_url, platform, recipient_name, message')
    // RLS already hides everything but approved; filtering explicitly too is
    // defense in depth (CLAUDE.md §9).
    .eq('status', 'approved')
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(PAGE_SIZE + 1);

  if (cursor !== undefined) {
    // Keyset condition matching the (created_at desc, id desc) sort:
    // strictly older, OR same instant with a smaller id (tiebreaker).
    query = query.or(
      `created_at.lt."${cursor.createdAt}",and(created_at.eq."${cursor.createdAt}",id.lt."${cursor.id}")`,
    );
  }

  const { data, error } = await query;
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
