/**
 * public.ts — anon-key Supabase client (public reads).
 *
 * What: The unprivileged client the public feed uses to read approved posts.
 *
 * Why a separate client: reads go through the anon (publishable) key so Row
 * Level Security is enforced by Postgres itself — only rows with
 * status = 'approved' are visible, no matter what the query asks for. Using
 * this client for the feed means a bug in feed code cannot leak
 * pending/flagged/rejected posts.
 *
 * Security notes:
 * - The anon key is designed to be safe in a browser (RLS restricts it), but
 *   this app performs all reads in Server Components, so there is no reason
 *   to ship any database client to the browser at all. `import 'server-only'`
 *   locks that in.
 * - Queries should still filter `status = 'approved'` explicitly — RLS is the
 *   enforcement, the explicit filter is defense in depth and documentation.
 */
import 'server-only';
import { createClient } from '@supabase/supabase-js';
import { env } from '@/lib/env';
import type { Database } from './types';

export const supabasePublic = createClient<Database>(
  env.NEXT_PUBLIC_SUPABASE_URL,
  env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  {
    auth: {
      // No user sessions exist in this app (visitors are anonymous).
      persistSession: false,
      autoRefreshToken: false,
    },
  },
);
