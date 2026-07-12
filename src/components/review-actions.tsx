'use client';

/**
 * ReviewActions — approve/reject buttons for one queued post. On success the
 * router refreshes so the server-rendered queue re-renders without the
 * decided post. A 409 means the post was already decided (e.g. double
 * click) — treated as "done", just refresh.
 */
import { useRouter } from 'next/navigation';
import { useState } from 'react';

export function ReviewActions({ postId }: { postId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState<'approve' | 'reject' | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function decide(action: 'approve' | 'reject') {
    setBusy(action);
    setError(null);
    try {
      const res = await fetch('/api/admin/review', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: postId, action }),
      });
      if (res.ok || res.status === 409) {
        router.refresh();
        return;
      }
      setError(res.status === 401 ? 'Session expired — log in again.' : 'Action failed — retry.');
    } catch {
      setError('Network error — retry.');
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="flex items-center gap-3">
      <button
        type="button"
        disabled={busy !== null}
        onClick={() => decide('approve')}
        className="cursor-pointer border border-edge px-4 py-1.5 text-xs tracking-wide transition-colors hover:border-ember hover:text-ember disabled:cursor-wait disabled:opacity-50"
      >
        {busy === 'approve' ? 'approving…' : 'approve'}
      </button>
      <button
        type="button"
        disabled={busy !== null}
        onClick={() => decide('reject')}
        className="cursor-pointer border border-edge px-4 py-1.5 text-xs tracking-wide text-ink-dim transition-colors hover:border-danger hover:text-danger disabled:cursor-wait disabled:opacity-50"
      >
        {busy === 'reject' ? 'rejecting…' : 'reject'}
      </button>
      {error !== null && <span className="text-xs text-danger">{error}</span>}
    </div>
  );
}
