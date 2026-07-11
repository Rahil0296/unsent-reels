import type { Metadata } from 'next';
import { SubmitForm } from '@/components/submit-form';

export const metadata: Metadata = {
  title: 'Say it now',
  description: 'Share the message you never sent, pinned to the reel that says it.',
};

/**
 * /submit — minimal, centered, calm (CLAUDE.md §12). Server Component shell;
 * only the form itself ships JavaScript to the browser.
 */
export default function SubmitPage() {
  return (
    <div className="mx-auto max-w-xl px-6 pt-14 pb-24 sm:pt-24">
      <h1 className="font-serif text-4xl leading-tight tracking-tight sm:text-5xl">
        Say the thing
        <br />
        you never sent.
      </h1>
      <p className="mt-4 text-ink-dim">
        Find the reel that says it. Write the words you kept. It stays anonymous — always.
      </p>
      <SubmitForm />
    </div>
  );
}
