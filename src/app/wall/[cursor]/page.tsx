import { notFound } from 'next/navigation';
import { FeedGrid } from '@/components/feed-grid';
import { decodeCursor, getFeedPage } from '@/lib/feed';

/**
 * /wall/[cursor] — older pages of the wall, one route per keyset cursor.
 *
 * Why a dynamic segment instead of ?before= on /: search params would force
 * the whole feed dynamic on every request. As a path segment, each visited
 * cursor page gets its own ISR cache entry (revalidate 60), and the home
 * page stays fully static.
 */
export const revalidate = 60;

/** No cursors are known at build time; pages are generated on demand. */
export function generateStaticParams(): { cursor: string }[] {
  return [];
}

export default async function WallPage({ params }: { params: Promise<{ cursor: string }> }) {
  const { cursor: raw } = await params;

  // The cursor arrives from the URL — untrusted. Anything that doesn't
  // decode to a valid (timestamp, uuid) pair is a 404, not an error.
  const cursor = decodeCursor(raw);
  if (cursor === null) notFound();

  const page = await getFeedPage({ cursor });

  return (
    <div className="mx-auto max-w-6xl px-6 pt-6 pb-24">
      <FeedGrid
        page={page}
        nextHref={page.nextCursor === null ? null : `/wall/${page.nextCursor}`}
        back={{ href: '/', label: '← newest' }}
      />
    </div>
  );
}
