import Link from 'next/link';
import { notFound } from 'next/navigation';
import { FeedGrid } from '@/components/feed-grid';
import { SearchInput } from '@/components/search-input';
import { type Cursor, decodeCursor, getFeedPage } from '@/lib/feed';
import { sanitizeSearchQuery } from '@/lib/search-query';

/**
 * / — the wall. Server Component.
 *
 * Rendering note: this page reads ?q= (recipient-name search), and reading
 * searchParams makes the route render per request — the fully static ISR
 * home from checkpoint 7 is superseded (tradeoff logged in DECISIONS.md).
 * The un-searched wall still paginates through /wall/[cursor], so older
 * pages keep their 60s ISR cache; search results paginate here via
 * ?q=…&before=… because they are inherently per-query.
 */

type HomeSearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function HomePage({ searchParams }: { searchParams: HomeSearchParams }) {
  const params = await searchParams;

  // ?q= is untrusted URL input: sanitized (control chars, whitespace, cap)
  // before it reaches the query or the page copy. '' means "no search".
  const query = sanitizeSearchQuery(params.q);

  // ?before= pages through search results only. Like /wall/[cursor], an
  // undecodable cursor is a 404, not an error.
  let cursor: Cursor | undefined;
  if (query !== '' && typeof params.before === 'string') {
    const decoded = decodeCursor(params.before);
    if (decoded === null) notFound();
    cursor = decoded;
  }

  const page = await getFeedPage(query === '' ? {} : { cursor, recipient: query });

  // Plain-wall pages hand off to the ISR-cached /wall/[cursor] routes;
  // search pages stay on / so the q param travels with the cursor.
  const nextHref =
    page.nextCursor === null
      ? null
      : query === ''
        ? `/wall/${page.nextCursor}`
        : `/?q=${encodeURIComponent(query)}&before=${page.nextCursor}`;

  return (
    <div className="mx-auto max-w-6xl px-6 pb-24">
      <section className="max-w-2xl pt-10 pb-14 sm:pt-16 sm:pb-20">
        <h1 className="font-serif text-4xl leading-tight tracking-tight sm:text-6xl">
          The things they never sent.
        </h1>
        <p className="mt-4 text-ink-dim">
          Anonymous words, each pinned to the reel that says it.{' '}
          <Link href="/submit" className="underline underline-offset-4 hover:text-ember">
            Add yours
          </Link>
          .
        </p>
      </section>
      <div className="mb-10">
        <SearchInput initialQuery={query} />
        {query !== '' && (
          <p className="mt-4 text-sm text-ink-dim" aria-live="polite">
            searching for <span className="font-serif text-ink italic">“{query}”</span>
          </p>
        )}
      </div>
      <FeedGrid
        page={page}
        nextHref={nextHref}
        back={
          cursor !== undefined
            ? { href: `/?q=${encodeURIComponent(query)}`, label: '← newest' }
            : undefined
        }
        searchQuery={query === '' ? undefined : query}
      />
    </div>
  );
}
