import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { isAdminRequest } from '@/lib/admin-auth';
import { supabaseAdmin } from '@/lib/supabase/server';
import type { Json } from '@/lib/supabase/types';
import { LogoutButton } from '@/components/logout-button';
import { ReviewActions } from '@/components/review-actions';

export const metadata: Metadata = {
  title: 'Review queue',
  robots: { index: false, follow: false },
};

/**
 * /admin — the human review queue. Server Component; reading the session
 * cookie makes it dynamic (rendered fresh per request, never cached).
 * Uses the service-role client: the queue must see pending/flagged posts,
 * which RLS hides from the anon key by design.
 */

/** Render the AI's audit record defensively — it's jsonb, shape not typed. */
function describeModeration(moderation: Json | null): string {
  if (moderation === null || typeof moderation !== 'object' || Array.isArray(moderation)) {
    return 'no moderation record';
  }
  const record = moderation as Record<string, Json | undefined>;
  const parts: string[] = [];
  if (typeof record.verdict === 'string') parts.push(`verdict: ${record.verdict}`);
  if (Array.isArray(record.categories)) parts.push(`categories: ${record.categories.join(', ')}`);
  if (typeof record.confidence === 'number') parts.push(`confidence: ${record.confidence}`);
  if (typeof record.error === 'string') parts.push(`error: ${record.error}`);
  return parts.length > 0 ? parts.join(' · ') : 'no moderation record';
}

const dateFormat = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'UTC',
});

export default async function AdminPage() {
  if (!(await isAdminRequest())) redirect('/admin/login');

  // Oldest first: fair queue, nothing waits forever at the bottom.
  const { data: queue, error } = await supabaseAdmin
    .from('posts')
    .select('id, created_at, reel_url, recipient_name, message, status, moderation')
    .in('status', ['pending', 'flagged'])
    .order('created_at', { ascending: true });
  if (error) {
    console.error(`[admin] queue query failed: ${error.code} ${error.message}`);
    throw new Error('queue query failed');
  }

  return (
    <div className="mx-auto max-w-3xl px-6 pt-10 pb-24">
      <div className="flex items-baseline justify-between">
        <h1 className="font-serif text-3xl tracking-tight">
          Review queue
          <span className="ml-3 font-mono text-sm text-ink-dim">{queue.length}</span>
        </h1>
        <LogoutButton />
      </div>

      {queue.length === 0 ? (
        <p className="mt-12 border border-dashed border-edge px-8 py-12 text-center text-ink-dim">
          Nothing waiting. The wall runs itself for now.
        </p>
      ) : (
        <ul className="mt-10 space-y-6">
          {queue.map((post) => (
            <li key={post.id} className="border border-edge bg-night-raised p-6">
              <div className="flex items-center justify-between text-xs text-ink-dim">
                <span
                  className={`border px-2 py-0.5 font-mono ${
                    post.status === 'flagged'
                      ? 'border-danger/40 text-danger'
                      : 'border-edge text-ink-dim'
                  }`}
                >
                  {post.status}
                </span>
                <time dateTime={post.created_at}>
                  {dateFormat.format(new Date(post.created_at))} UTC
                </time>
              </div>

              <p className="mt-4 font-serif text-sm text-ink-dim italic">
                to {post.recipient_name},
              </p>
              <blockquote className="mt-2 font-serif text-lg leading-relaxed whitespace-pre-line">
                {post.message}
              </blockquote>

              <p className="mt-4 font-mono text-xs text-ink-dim">
                {describeModeration(post.moderation)}
              </p>
              <a
                href={post.reel_url}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-1 inline-block font-mono text-xs text-ink-dim underline underline-offset-4 transition-colors hover:text-ember"
              >
                {post.reel_url}
              </a>

              <div className="mt-5 border-t border-edge pt-4">
                <ReviewActions postId={post.id} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
