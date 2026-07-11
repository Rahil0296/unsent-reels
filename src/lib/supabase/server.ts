/**
 * server.ts — service-role Supabase client (admin).
 *
 * What: The privileged database client used by API route handlers for all
 * writes: inserting submissions, updating moderation status, caching previews.
 *
 * Why: The service-role (secret) key bypasses Row Level Security, which is
 * exactly what server-side writes need — and exactly why this client must
 * never exist anywhere the browser can reach.
 *
 * Security notes:
 * - `import 'server-only'` turns any import from a Client Component into a
 *   build-time error, so the secret key cannot leak into the client bundle.
 * - Every route using this client is responsible for validating input first;
 *   RLS will not save you here.
 */
import 'server-only';
import { createClient } from '@supabase/supabase-js';
import { env } from '@/lib/env';
import type { Database } from './types';

export const supabaseAdmin = createClient<Database>(
  env.NEXT_PUBLIC_SUPABASE_URL,
  env.SUPABASE_SERVICE_ROLE_KEY,
  {
    auth: {
      // Stateless server-side client for a shared secret key: there is no
      // user session to persist, refresh, or read back from storage.
      persistSession: false,
      autoRefreshToken: false,
    },
  },
);
