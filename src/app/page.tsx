import { headers } from 'next/headers';
import Link from 'next/link';
import { FeedGrid } from '@/components/feed-grid';
import { SearchInput } from '@/components/search-input';
import { getFeedPage, getHybridSearchPage } from '@/lib/feed';
import { getClientIpFromHeaders, hashIp } from '@/lib/ratelimit';
import { sanitizeSearchQuery } from '@/lib/search-query';

/**
 * / — the wall. Server Component.
 *
 * Rendering note: this page reads ?q= (hybrid search), and reading
 * searchParams makes the route render per request — the fully static ISR
 * home from checkpoint 7 is superseded (tradeoff logged in DECISIONS.md).
 * The un-searched wall still paginates through /wall/[cursor], so older
 * pages keep their 60s ISR cache.
 *
 * Search results are ONE relevance-ranked page (no cursor): fused lexical +
 * semantic ranking has no stable sort column to keyset over, and the
 * PAGE_SIZE best matches are the product anyway.
 */

type HomeSearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function HomePage({ searchParams }: { searchParams: HomeSearchParams }) {
  const params = await searchParams;

  // ?q= is untrusted URL input: sanitized (control chars, whitespace, cap)
  // before it reaches the query or the page copy. '' means "no search".
  const query = sanitizeSearchQuery(params.q);

  let page;
  if (query === '') {
    page = await getFeedPage();
  } else {
    // The IP hash only rate-limits cache-miss embedding calls (quota guard,
    // not security) — the same salted-hash identity submissions use.
    const requestHeaders = await headers();
    page = await getHybridSearchPage(query, hashIp(getClientIpFromHeaders(requestHeaders)));
  }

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
        nextHref={page.nextCursor === null ? null : `/wall/${page.nextCursor}`}
        searchQuery={query === '' ? undefined : query}
      />
    </div>
  );
}
