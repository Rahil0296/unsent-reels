/**
 * FeedGrid — the masonry wall plus its pagination footer. Server Component.
 *
 * Masonry via CSS columns (mobile-first: 1 → 2 → 3): cards flow into
 * balanced columns with zero JavaScript, exactly what the design spec asks
 * for. Pagination is a plain link — crawlable, shareable, no client state.
 * The caller builds the hrefs: the plain wall pages through /wall/[cursor];
 * search results are a single fused-relevance page (nextHref null).
 */
import Link from 'next/link';
import { PAGE_SIZE, type FeedPage } from '@/lib/feed';
import { PostCard } from '@/components/post-card';

interface FeedGridProps {
  page: FeedPage;
  /** Link to the next (older) page of results, or null when at the end. */
  nextHref: string | null;
  /** Optional link back to the start (top of wall / first search page). */
  back?: { href: string; label: string };
  /** The active search term, when the grid is showing search results. */
  searchQuery?: string;
}

export function FeedGrid({ page, nextHref, back, searchQuery }: FeedGridProps) {
  if (page.posts.length === 0) {
    if (searchQuery !== undefined) {
      return (
        <div className="border border-dashed border-edge px-8 py-16 text-center">
          <p className="font-serif text-2xl">No posts for “{searchQuery}”.</p>
          <p className="mt-3 text-ink-dim">
            Nothing on the wall is addressed to that name —{' '}
            <Link href="/" className="underline underline-offset-4 hover:text-ember">
              see everything
            </Link>{' '}
            or{' '}
            <Link href="/submit" className="underline underline-offset-4 hover:text-ember">
              be the first to write it
            </Link>
          </p>
        </div>
      );
    }
    return (
      <div className="border border-dashed border-edge px-8 py-16 text-center">
        <p className="font-serif text-2xl">The wall is bare.</p>
        <p className="mt-3 text-ink-dim">
          Be the first to leave something —{' '}
          <Link href="/submit" className="underline underline-offset-4 hover:text-ember">
            say it now
          </Link>
        </p>
      </div>
    );
  }

  return (
    <>
      <div className="columns-1 gap-5 sm:columns-2 lg:columns-3">
        {page.posts.map((post) => (
          <PostCard key={post.id} post={post} />
        ))}
      </div>
      <nav className="mt-12 flex items-center justify-between text-sm" aria-label="pagination">
        {back !== undefined ? (
          <Link href={back.href} className="text-ink-dim transition-colors hover:text-ember">
            {back.label}
          </Link>
        ) : (
          <span />
        )}
        {nextHref !== null ? (
          <Link href={nextHref} className="text-ink transition-colors hover:text-ember">
            older →
          </Link>
        ) : searchQuery !== undefined && page.posts.length >= PAGE_SIZE ? (
          // A full search page is a top-k cut, not the end of the data —
          // don't claim "everything" when more distant matches exist.
          <span className="text-ink-dim italic">the {PAGE_SIZE} closest matches.</span>
        ) : (
          <span className="text-ink-dim italic">that’s everything.</span>
        )}
      </nav>
    </>
  );
}
