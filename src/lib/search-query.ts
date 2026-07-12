/**
 * search-query.ts — recipient-name search term handling.
 *
 * What: turns the raw `?q=` URL param into a safe, bounded search term, and
 * escapes it for embedding in a SQL LIKE/ILIKE pattern.
 *
 * Why a separate module (not feed.ts): feed.ts is server-only, but the
 * search input (a Client Component) shares the length cap for its maxLength
 * attribute. This module is pure logic with no secrets, so it is safe on
 * both sides — the same pattern as url-allowlist.ts.
 *
 * Security notes:
 * - The term is user input headed for an ILIKE pattern. Supabase/PostgREST
 *   send filter values as encoded parameters (no SQL injection surface),
 *   but LIKE wildcards would still let a crafted query match unintended
 *   rows: `%` and `_` are escaped so they match literally, and `*` is
 *   stripped outright because PostgREST rewrites unescaped `*` to `%`
 *   before the pattern reaches LIKE (a literal `*` is inexpressible there).
 * - Control characters are stripped (single-line field, like the name field
 *   on submit) and the length is capped. recipient_name is at most 20 chars,
 *   so any longer term already matches nothing — the 64-char cap only bounds
 *   pattern/URL size without changing what a query can return.
 */

export const SEARCH_QUERY_MAX_LENGTH = 64;

/**
 * Normalize the raw `?q=` value into a search term (or '' for "no search").
 * Accepts what Next.js hands a page for a search param: repeated params
 * arrive as an array, which is not a meaningful search — treated as absent.
 */
export function sanitizeSearchQuery(raw: string | string[] | undefined): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\x00-\x1F\x7F-\x9F]/g, '') // control chars (C0/C1 + DEL)
    .replace(/\*/g, '') // PostgREST treats * as % — see security notes
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, SEARCH_QUERY_MAX_LENGTH)
    .trim();
}

/**
 * Escape LIKE/ILIKE wildcards so a term matches literally when embedded in
 * a '%term%' pattern: \ → \\, % → \%, _ → \_.
 */
export function escapeLikePattern(term: string): string {
  return term.replace(/[\\%_]/g, (char) => `\\${char}`);
}
