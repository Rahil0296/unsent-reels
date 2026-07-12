import type { Metadata } from 'next';
import Link from 'next/link';
import { Fraunces, Geist, Geist_Mono } from 'next/font/google';
import './globals.css';

// Fraunces: the editorial serif that carries the confessions (§12 —
// typography-first, the message is the hero). Geist covers UI chrome.
const fraunces = Fraunces({ variable: '--font-fraunces', subsets: ['latin'] });
const geistSans = Geist({ variable: '--font-geist-sans', subsets: ['latin'] });
const geistMono = Geist_Mono({ variable: '--font-geist-mono', subsets: ['latin'] });

export const metadata: Metadata = {
  title: {
    default: 'The Unsent Reels',
    template: '%s — The Unsent Reels',
  },
  description:
    'An anonymous wall of the things people never sent, each one pinned to the reel that says it best.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${fraunces.variable} ${geistSans.variable} ${geistMono.variable}`}>
      <body className="min-h-dvh bg-night font-sans text-ink antialiased">
        <header className="mx-auto flex max-w-6xl items-baseline justify-between px-6 py-6">
          <Link
            href="/"
            className="font-serif text-lg tracking-tight transition-colors hover:text-ember"
          >
            The Unsent Reels
          </Link>
          <Link href="/submit" className="text-sm text-ink-dim transition-colors hover:text-ember">
            share yours →
          </Link>
        </header>
        <main>{children}</main>
        <footer className="mx-auto max-w-6xl px-6 py-10 text-center">
          <a
            href="https://theunsentproject.com"
            target="_blank"
            rel="noopener noreferrer"
            className="text-xs text-ink-dim transition-colors hover:text-ember"
          >
            Inspired by The Unsent Project
          </a>
        </footer>
      </body>
    </html>
  );
}
