import Link from 'next/link';
import { FeedGrid } from '@/components/feed-grid';
import { getFeedPage } from '@/lib/feed';

/**
 * / — the wall. Server Component, ISR-cached: the page regenerates at most
 * every 60 seconds, so the feed is fast (served static) but never more than
 * a minute stale. Older pages live at /wall/[cursor] so this route stays
 * fully static — reading a cursor from the URL here would force every
 * request to render dynamically.
 */
export const revalidate = 60;

export default async function HomePage() {
  const page = await getFeedPage();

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
      <FeedGrid page={page} />
    </div>
  );
}
