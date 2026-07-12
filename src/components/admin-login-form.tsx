'use client';

/**
 * AdminLoginForm — password form for /admin/login. Client Component (the
 * only interactivity: posting credentials and reacting to the result).
 * Errors are the server's generic codes mapped to fixed strings — a wrong
 * password and a right-shaped-but-wrong one look identical.
 */
import { useRouter } from 'next/navigation';
import { useState } from 'react';

export function AdminLoginForm() {
  const router = useRouter();
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await fetch('/api/admin/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      if (res.ok) {
        // refresh() re-runs the server components so /admin sees the cookie.
        router.push('/admin');
        router.refresh();
        return;
      }
      if (res.status === 429) {
        const retryAfter = Number(res.headers.get('Retry-After') ?? 900);
        setError(
          `Too many attempts. Try again in ~${Math.max(1, Math.ceil(retryAfter / 60))} min.`,
        );
      } else {
        setError('Wrong password.');
      }
    } catch {
      setError('Couldn’t reach the server.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="mt-10 space-y-6">
      <div>
        <label htmlFor="admin-password" className="block text-sm text-ink-dim">
          Admin password
        </label>
        <input
          id="admin-password"
          name="password"
          type="password"
          required
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="mt-2 w-full border-b border-edge bg-transparent py-2 font-mono text-sm focus:border-ember focus:outline-none"
        />
      </div>
      {error !== null && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={busy || password.length === 0}
        className="cursor-pointer border border-edge px-6 py-2.5 text-sm tracking-wide transition-colors hover:border-ember hover:text-ember disabled:cursor-wait disabled:opacity-50"
      >
        {busy ? 'checking…' : 'enter'}
      </button>
    </form>
  );
}
