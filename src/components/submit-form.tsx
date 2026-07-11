'use client';

/**
 * SubmitForm — the interactive half of /submit.
 *
 * What: Two fields (reel link + message), a live character counter, instant
 * client-side URL feedback, and the three async states the spec requires:
 * submitting → approved instantly | sent for review.
 *
 * Why a Client Component: this is the one place the app needs browser
 * interactivity. Everything else on the page stays server-rendered.
 *
 * Security notes:
 * - Client-side validation here is UX, not defense: the server re-runs the
 *   same URL allowlist and Zod validation on every request. Reusing
 *   validateReelUrl (pure logic, no secrets) keeps both sides in agreement.
 * - Error hints only ever describe the visitor's own input; server error
 *   codes are mapped to fixed strings — nothing from the server is echoed.
 */
import Link from 'next/link';
import { useId, useState } from 'react';
import { validateReelUrl, type ReelUrlError } from '@/lib/url-allowlist';

const MESSAGE_LIMIT = 500;
const NAME_LIMIT = 20;

/** Friendly hints per allowlist reason code (about the user's own input). */
const URL_HINTS: Record<ReelUrlError, string> = {
  empty: 'Paste a link to a reel.',
  too_long: 'That link is too long to be a share link.',
  unparseable: 'That doesn’t look like a link — copy it straight from the app.',
  not_https: 'Links must start with https://',
  has_credentials: 'That link has extra characters we can’t accept — use the app’s Share button.',
  has_port: 'That link has extra characters we can’t accept — use the app’s Share button.',
  host_not_allowed: 'Only Instagram Reels links are accepted.',
  path_not_allowed: 'That’s Instagram, but not a Reel — open the Reel and use Share → Copy link.',
};

type Phase = 'idle' | 'submitting' | 'approved' | 'pending';

export function SubmitForm() {
  const [phase, setPhase] = useState<Phase>('idle');
  const [reelUrl, setReelUrl] = useState('');
  const [recipientName, setRecipientName] = useState('');
  const [message, setMessage] = useState('');
  const [urlError, setUrlError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const urlErrorId = useId();
  const nameCounterId = useId();
  const counterId = useId();

  const remaining = MESSAGE_LIMIT - message.length;
  const nameRemaining = NAME_LIMIT - recipientName.length;

  function resetForm() {
    setPhase('idle');
    setReelUrl('');
    setRecipientName('');
    setMessage('');
    setUrlError(null);
    setFormError(null);
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setUrlError(null);
    setFormError(null);

    // Instant local checks first — same rules the server enforces.
    const url = validateReelUrl(reelUrl);
    if (!url.ok) {
      setUrlError(URL_HINTS[url.reason]);
      return;
    }
    if (recipientName.trim().length === 0) {
      setFormError('Say who it was for — a first name is enough.');
      return;
    }
    if (message.trim().length === 0) {
      setFormError('Write the message first — that’s the whole point.');
      return;
    }

    setPhase('submitting');
    try {
      const res = await fetch('/api/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reelUrl, recipientName, message }),
      });
      const data = (await res.json().catch(() => null)) as {
        status?: string;
        error?: string;
        reason?: ReelUrlError;
      } | null;

      if (res.ok && data?.status === 'approved') {
        setPhase('approved');
        return;
      }
      if (res.ok && data?.status === 'pending_review') {
        setPhase('pending');
        return;
      }

      setPhase('idle');
      if (res.status === 429) {
        const retryAfter = Number(res.headers.get('Retry-After') ?? 3600);
        const minutes = Math.max(1, Math.ceil(retryAfter / 60));
        setFormError(
          `You’ve shared a lot in the past hour. Try again in about ${minutes} minute${minutes === 1 ? '' : 's'}.`,
        );
      } else if (data?.error === 'invalid_url' && data.reason !== undefined) {
        setUrlError(URL_HINTS[data.reason] ?? URL_HINTS.unparseable);
      } else {
        setFormError('Something went wrong on our side. Your words are safe — try again.');
      }
    } catch {
      setPhase('idle');
      setFormError('Couldn’t reach the server. Check your connection and try again.');
    }
  }

  // Success states replace the form entirely: calm, final, one action.
  if (phase === 'approved' || phase === 'pending') {
    return (
      <div role="status" className="mt-14 border-t border-edge pt-10">
        <p className="font-serif text-3xl text-ember">
          {phase === 'approved' ? 'It’s on the wall.' : 'Sent.'}
        </p>
        <p className="mt-3 max-w-md text-ink-dim">
          {phase === 'approved'
            ? 'Your words are up, anonymous as promised.'
            : 'A person will take one more look before it appears. Nothing about you travels with it.'}
        </p>
        <div className="mt-8 flex gap-6 text-sm">
          <Link href="/" className="text-ink underline underline-offset-4 hover:text-ember">
            see the wall
          </Link>
          <button
            type="button"
            onClick={resetForm}
            className="cursor-pointer text-ink-dim hover:text-ember"
          >
            write another
          </button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="mt-12 space-y-8">
      <div>
        <label htmlFor="reel-url" className="block text-sm text-ink-dim">
          The reel
        </label>
        <input
          id="reel-url"
          name="reelUrl"
          type="url"
          required
          value={reelUrl}
          onChange={(e) => {
            setReelUrl(e.target.value);
            setUrlError(null);
          }}
          placeholder="https://www.instagram.com/reel/…"
          aria-invalid={urlError !== null}
          aria-describedby={urlError !== null ? urlErrorId : undefined}
          className="mt-2 w-full border-b border-edge bg-transparent py-2 font-mono text-sm placeholder:text-ink-dim/50 focus:border-ember focus:outline-none"
        />
        {urlError !== null && (
          <p id={urlErrorId} className="mt-2 text-sm text-danger">
            {urlError}
          </p>
        )}
      </div>

      <div>
        <div className="flex items-baseline justify-between">
          <label htmlFor="recipient-name" className="block text-sm text-ink-dim">
            Who it was for
          </label>
          <span
            id={nameCounterId}
            aria-live="polite"
            className={`font-mono text-xs ${nameRemaining <= 5 ? 'text-ember' : 'text-ink-dim'}`}
          >
            {recipientName.length} / {NAME_LIMIT}
          </span>
        </div>
        <input
          id="recipient-name"
          name="recipientName"
          type="text"
          required
          maxLength={NAME_LIMIT}
          value={recipientName}
          onChange={(e) => setRecipientName(e.target.value)}
          placeholder="To…"
          aria-describedby={nameCounterId}
          className="mt-2 w-full border-b border-edge bg-transparent py-2 font-serif text-xl placeholder:text-ink-dim/50 focus:border-ember focus:outline-none"
        />
      </div>

      <div>
        <div className="flex items-baseline justify-between">
          <label htmlFor="message" className="block text-sm text-ink-dim">
            The words you never sent
          </label>
          <span
            id={counterId}
            aria-live="polite"
            className={`font-mono text-xs ${remaining <= 50 ? 'text-ember' : 'text-ink-dim'}`}
          >
            {message.length} / {MESSAGE_LIMIT}
          </span>
        </div>
        <textarea
          id="message"
          name="message"
          required
          rows={5}
          maxLength={MESSAGE_LIMIT}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="i kept this draft for two years…"
          aria-describedby={counterId}
          className="mt-2 w-full resize-y border-b border-edge bg-transparent py-2 font-serif text-xl leading-relaxed placeholder:text-ink-dim/50 focus:border-ember focus:outline-none"
        />
      </div>

      {formError !== null && (
        <p role="alert" className="text-sm text-danger">
          {formError}
        </p>
      )}

      <div className="flex items-center justify-between">
        <button
          type="submit"
          disabled={phase === 'submitting'}
          className="cursor-pointer border border-edge px-6 py-2.5 text-sm tracking-wide transition-colors hover:border-ember hover:text-ember disabled:cursor-wait disabled:opacity-50"
        >
          {phase === 'submitting' ? 'sending…' : 'leave it on the wall'}
        </button>
        <p className="text-xs text-ink-dim">anonymous · reviewed before it appears</p>
      </div>
    </form>
  );
}
