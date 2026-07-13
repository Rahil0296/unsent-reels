/**
 * PostCard — one confession on the wall. Server Component (zero client JS).
 *
 * Typography-first per the design spec: the message is the hero in the
 * editorial serif; the reel link and date are quiet footer chrome. This IS
 * the "branded static card" preview path — Instagram's oEmbed requires a
 * Meta app token, so cards render the platform icon + message instead of a
 * fetched thumbnail (documented limitation).
 *
 * Security notes: all user content ({recipient_name}, {message}) renders
 * through React's default escaping — no dangerouslySetInnerHTML anywhere.
 * reel_url comes from the database, where only allowlist-validated,
 * query-stripped https://instagram.com URLs can exist.
 */
import Link from 'next/link';
import type { FeedPost } from '@/lib/feed';

/** Minimal Instagram glyph, inherits currentColor. */
function InstagramIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      aria-hidden="true"
      className={className}
    >
      <rect x="2.5" y="2.5" width="19" height="19" rx="5.5" />
      <circle cx="12" cy="12" r="4.5" />
      <circle cx="17.8" cy="6.2" r="1.2" fill="currentColor" stroke="none" />
    </svg>
  );
}

/** Stable, timezone-independent date label (the feed is ISR-cached). */
const dateFormat = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  timeZone: 'UTC',
});

interface PostCardProps {
  post: FeedPost;
  /** False on /post/[id] itself, where the card IS the permalink. */
  withPermalink?: boolean;
}

export function PostCard({ post, withPermalink = true }: PostCardProps) {
  return (
    <article className="mb-5 break-inside-avoid border border-edge border-l-2 border-l-instagram/40 bg-night-raised p-6 transition-colors hover:border-l-instagram">
      <p className="font-serif text-sm text-ink-dim italic">to {post.recipient_name},</p>
      {/* whitespace-pre-line: confessions keep their line breaks. */}
      <blockquote className="mt-3 font-serif text-xl leading-relaxed whitespace-pre-line">
        {post.message}
      </blockquote>
      <footer className="mt-6 flex items-center justify-between text-xs text-ink-dim">
        <a
          href={post.reel_url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 transition-colors hover:text-instagram"
        >
          <InstagramIcon className="h-3.5 w-3.5" />
          watch the reel
        </a>
        {withPermalink ? (
          // The date doubles as the card's permalink — quiet, always there.
          <Link
            href={`/post/${post.id}`}
            className="transition-colors hover:text-ember"
            aria-label="open this post"
          >
            <time dateTime={post.created_at}>{dateFormat.format(new Date(post.created_at))}</time>
          </Link>
        ) : (
          <time dateTime={post.created_at}>{dateFormat.format(new Date(post.created_at))}</time>
        )}
      </footer>
    </article>
  );
}
