/**
 * POST /api/admin/review — approve or reject a queued post.
 *
 * Auth is checked BEFORE the body is parsed: unauthenticated callers get an
 * unconditional 401 and never learn whether their payload validated (no
 * free validation oracle).
 *
 * State rules: only 'pending' and 'flagged' posts are reviewable. The update
 * re-asserts that state in its WHERE clause, so a double-click or a raced
 * duplicate request can't re-review an already-decided post (409 instead).
 * Approving/rejecting stamps moderation.reviewed_by_human = true (§7).
 */
import { after } from 'next/server';
import { z } from 'zod';
import { isAdminRequest } from '@/lib/admin-auth';
import { embedPost } from '@/lib/embed-post';
import { supabaseAdmin } from '@/lib/supabase/server';
import type { Json } from '@/lib/supabase/types';

const reviewSchema = z.strictObject({
  id: z.uuid(),
  action: z.enum(['approve', 'reject']),
});

export async function POST(request: Request): Promise<Response> {
  if (!(await isAdminRequest())) {
    return Response.json({ error: 'unauthorized' }, { status: 401 });
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return Response.json({ error: 'invalid_body' }, { status: 400 });
  }
  const body = reviewSchema.safeParse(rawBody);
  if (!body.success) {
    return Response.json({ error: 'invalid_body' }, { status: 400 });
  }
  const { id, action } = body.data;

  // Verify the post exists and is in a reviewable state (§7).
  const { data: post, error: fetchError } = await supabaseAdmin
    .from('posts')
    .select('id, status, moderation')
    .eq('id', id)
    .maybeSingle();
  if (fetchError) {
    console.error(`[review] fetch failed: ${fetchError.code} ${fetchError.message}`);
    return Response.json({ error: 'server_error' }, { status: 500 });
  }
  if (post === null) {
    return Response.json({ error: 'not_found' }, { status: 404 });
  }
  if (post.status !== 'pending' && post.status !== 'flagged') {
    return Response.json({ error: 'not_reviewable' }, { status: 409 });
  }

  // Preserve the AI's audit record and stamp the human decision on top.
  const existingModeration: Record<string, Json | undefined> =
    post.moderation !== null &&
    typeof post.moderation === 'object' &&
    !Array.isArray(post.moderation)
      ? post.moderation
      : {};
  const newStatus = action === 'approve' ? 'approved' : 'rejected';

  const { data: updated, error: updateError } = await supabaseAdmin
    .from('posts')
    .update({
      status: newStatus,
      moderation: { ...existingModeration, reviewed_by_human: true },
    })
    .eq('id', id)
    // Optimistic concurrency: only transition out of a reviewable state.
    .in('status', ['pending', 'flagged'])
    .select('id');
  if (updateError) {
    console.error(`[review] update failed: ${updateError.code} ${updateError.message}`);
    return Response.json({ error: 'server_error' }, { status: 500 });
  }
  if (updated === null || updated.length === 0) {
    // Someone (or a second click) reviewed it between our read and write.
    return Response.json({ error: 'not_reviewable' }, { status: 409 });
  }

  // Human-approved posts get their search embedding after the response —
  // best-effort, same contract as the auto-approval path in /api/submit.
  if (newStatus === 'approved') {
    after(() => embedPost(id));
  }

  return Response.json({ ok: true, status: newStatus });
}
