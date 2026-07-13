import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { EchoStrip } from '@/components/echo-strip';
import { PostCard } from '@/components/post-card';
import { getPost } from '@/lib/feed';
import { getEchoes } from '@/lib/semantic-search';

/**
 * /post/[id] — one confession's permalink, plus its echoes.
 *
 * ISR (revalidate 300): each visited post caches for five minutes, so the
 * echoes RPC costs at most one call per post per window — the per-render
 * fan-out the project forbids never happens. The id arrives from the URL —
 * untrusted — so it is schema-checked before touching the database, and
 * RLS makes unapproved ids indistinguishable from nonexistent ones (404).
 */
export const revalidate = 300;

/** No ids are known at build time; pages are generated on demand. */
export function generateStaticParams(): { id: string }[] {
  return [];
}

const idSchema = z.uuid();

interface PostPageProps {
  params: Promise<{ id: string }>;
}

export async function generateMetadata({ params }: PostPageProps): Promise<Metadata> {
  const { id } = await params;
  const parsed = idSchema.safeParse(id);
  if (!parsed.success) return {};
  // cache() on getPost dedupes this with the page's own fetch.
  const post = await getPost(parsed.data);
  return post === null ? {} : { title: `to ${post.recipient_name}` };
}

export default async function PostPage({ params }: PostPageProps) {
  const { id } = await params;
  const parsed = idSchema.safeParse(id);
  if (!parsed.success) notFound();

  const post = await getPost(parsed.data);
  if (post === null) notFound();

  const echoes = await getEchoes(post.id);

  return (
    <div className="mx-auto max-w-2xl px-6 pt-6 pb-24">
      <nav className="mb-8 text-sm">
        <Link href="/" className="text-ink-dim transition-colors hover:text-ember">
          ← the wall
        </Link>
      </nav>
      {/* The card links to its own permalink everywhere else; here it IS
          the permalink, so the date stays plain text. */}
      <PostCard post={post} withPermalink={false} />
      <EchoStrip echoes={echoes} />
    </div>
  );
}
