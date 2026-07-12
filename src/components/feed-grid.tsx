/**
 * FeedGrid — the masonry wall plus its pagination footer. Server Component.
 *
 * Masonry via CSS columns (mobile-first: 1 → 2 → 3): cards flow into
 * balanced columns with zero JavaScript, exactly what the design spec asks
 * for. Pagination is a plain link to the next keyset cursor — crawlable,
 * shareable, no client state.
 */
import Link from 'next/link';
import type { FeedPage } from '@/lib/feed';
import { PostCard } from '@/components/post-card';

interface FeedGridProps {
  page: FeedPage;
  /** True on /wall/[cursor] pages so readers can jump back to the top. */
  showBackToStart?: boolean;
}

export function FeedGrid({ page, showBackToStart = false }: FeedGridProps) {
  if (page.posts.length === 0) {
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
        {showBackToStart ? (
          <Link href="/" className="text-ink-dim transition-colors hover:text-ember">
            ← newest
          </Link>
        ) : (
          <span />
        )}
        {page.nextCursor !== null ? (
          <Link
            href={`/wall/${page.nextCursor}`}
            className="text-ink transition-colors hover:text-ember"
          >
            older →
          </Link>
        ) : (
          <span className="text-ink-dim italic">that’s everything.</span>
        )}
      </nav>
    </>
  );
}
