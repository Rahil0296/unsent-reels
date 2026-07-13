/**
 * EchoStrip — up to three confessions nearest in meaning to the one above
 * ("echoes"). Server Component, zero client JS.
 *
 * Renders nothing at all when no neighbor clears the similarity bar —
 * an empty "echoes" heading would be noise, and absence needs no apology.
 * Each entry is one truncated line (CSS truncate: message newlines collapse
 * under nowrap) linking to that post's own permalink.
 */
import Link from 'next/link';
import type { FeedPost } from '@/lib/feed';

export function EchoStrip({ echoes }: { echoes: FeedPost[] }) {
  if (echoes.length === 0) return null;

  return (
    <section className="mt-14 border-t border-edge pt-8" aria-label="posts with a similar feeling">
      <h2 className="text-xs tracking-[0.2em] text-ink-dim uppercase">echoes</h2>
      <ul className="mt-5 space-y-4">
        {echoes.map((echo) => (
          <li key={echo.id}>
            <Link href={`/post/${echo.id}`} className="group block">
              <p className="truncate font-serif text-lg text-ink-dim italic transition-colors group-hover:text-ink">
                to {echo.recipient_name} — {echo.message}
              </p>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
