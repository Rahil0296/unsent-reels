/**
 * embed-post.ts — write-side glue: embed one approved post, best-effort.
 *
 * What: fetches a post by id, embeds its text (embeddings.ts), and stores
 * the vector with the service-role client. Called from `after()` in the two
 * places a post becomes approved — the auto-approval path in /api/submit
 * and the human approval path in /api/admin/review — so the submitter's
 * (or admin's) response latency never includes the embedding call.
 *
 * Why a separate module (not embeddings.ts): embeddings.ts stays a pure
 * Gemini client that Vitest can import with only the SDK mocked; this file
 * pulls in the service-role client, which is hard server-only.
 *
 * Security notes:
 * - Never throws: it runs post-response inside `after()`, where an escaped
 *   exception is pure log noise. Every failure path logs a code (never
 *   message content) and leaves the column null — the backfill sweep
 *   (scripts/backfill-embeddings.mjs) retries nulls later.
 * - Only approved posts are embedded, and re-embedding is skipped
 *   (idempotent under double-fire — e.g. a raced double approval).
 */
import 'server-only';
import { embedDocument } from '@/lib/embeddings';
import { supabaseAdmin } from '@/lib/supabase/server';

export async function embedPost(postId: string): Promise<void> {
  try {
    const { data: post, error: fetchError } = await supabaseAdmin
      .from('posts')
      .select('recipient_name, message, status, embedding')
      .eq('id', postId)
      .maybeSingle();
    if (fetchError) {
      console.error(`[embed-post] fetch failed: ${fetchError.code} ${fetchError.message}`);
      return;
    }
    // Deleted between approval and now, no longer approved, or already
    // embedded — all fine, nothing to do.
    if (post === null || post.status !== 'approved' || post.embedding !== null) return;

    const vector = await embedDocument(post.recipient_name, post.message);
    if (vector === null) return; // cause already logged by embeddings.ts

    const { error: updateError } = await supabaseAdmin
      .from('posts')
      .update({ embedding: vector })
      .eq('id', postId);
    if (updateError) {
      console.error(`[embed-post] update failed: ${updateError.code} ${updateError.message}`);
    }
  } catch (error: unknown) {
    // Belt and braces for the after() context — log the type, keep quiet.
    console.error(`[embed-post] unexpected: ${error instanceof Error ? error.name : typeof error}`);
  }
}
