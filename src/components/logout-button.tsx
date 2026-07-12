'use client';

/**
 * LogoutButton — DELETEs the admin session cookie and returns to the login
 * page. Kept as its own tiny Client Component so the admin queue page stays
 * a Server Component.
 */
import { useRouter } from 'next/navigation';
import { useState } from 'react';

export function LogoutButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function logout() {
    setBusy(true);
    try {
      await fetch('/api/admin/session', { method: 'DELETE' });
    } finally {
      router.push('/admin/login');
      router.refresh();
    }
  }

  return (
    <button
      type="button"
      onClick={logout}
      disabled={busy}
      className="cursor-pointer text-xs text-ink-dim transition-colors hover:text-ember disabled:opacity-50"
    >
      {busy ? 'logging out…' : 'log out'}
    </button>
  );
}
