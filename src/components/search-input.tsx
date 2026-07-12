'use client';

/**
 * SearchInput — the wall's recipient-name search box. Client Component: the
 * only interactivity is debouncing keystrokes into the URL.
 *
 * The query lives in the URL (?q=) rather than client state so results are
 * shareable/linkable and filtered on the server — this component never sees
 * or filters post data itself. router.replace (not push) keeps half-typed
 * queries from flooding the history stack; useTransition surfaces a quiet
 * "searching…" hint while the server round-trip is in flight.
 */
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useTransition } from 'react';
import { SEARCH_QUERY_MAX_LENGTH } from '@/lib/search-query';

/** Long enough to let typing settle, short enough to feel live. */
const DEBOUNCE_MS = 300;

export function SearchInput({ initialQuery }: { initialQuery: string }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const debounce = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // Drop any in-flight debounce if the component unmounts mid-typing.
  useEffect(() => () => clearTimeout(debounce.current), []);

  function handleChange(event: React.ChangeEvent<HTMLInputElement>) {
    const raw = event.target.value;
    clearTimeout(debounce.current);
    debounce.current = setTimeout(() => {
      const query = raw.trim();
      startTransition(() => {
        // The server sanitizes ?q= on arrival; nothing to pre-clean here.
        router.replace(query === '' ? '/' : `/?q=${encodeURIComponent(query)}`, {
          scroll: false,
        });
      });
    }, DEBOUNCE_MS);
  }

  return (
    <div className="relative max-w-xs">
      <label htmlFor="recipient-search" className="sr-only">
        Search posts by recipient name
      </label>
      <input
        id="recipient-search"
        type="search"
        defaultValue={initialQuery}
        onChange={handleChange}
        placeholder="search a name…"
        maxLength={SEARCH_QUERY_MAX_LENGTH}
        autoComplete="off"
        spellCheck={false}
        className="w-full border-b border-edge bg-transparent py-2 text-sm placeholder:text-ink-dim/50 focus:border-ember focus:outline-none"
      />
      {isPending && (
        <span
          aria-hidden="true"
          className="absolute top-1/2 right-0 -translate-y-1/2 animate-pulse text-xs text-ink-dim"
        >
          searching…
        </span>
      )}
    </div>
  );
}
