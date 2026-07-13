/**
 * redis.ts — the shared Upstash Redis REST client.
 *
 * What: one client instance reused by every Redis consumer (the rate
 * limiters in ratelimit.ts, the query-embedding cache in
 * semantic-search.ts) so connection config lives in exactly one place.
 *
 * Security notes: the REST token comes from env.ts and is server-only —
 * `import 'server-only'` turns any client-component import into a build
 * error. Consumers must treat Redis as best-effort (fail open / degrade):
 * nothing security-critical may depend on it being reachable.
 */
import 'server-only';
import { Redis } from '@upstash/redis';
import { env } from '@/lib/env';

export const redis = new Redis({
  url: env.UPSTASH_REDIS_REST_URL,
  token: env.UPSTASH_REDIS_REST_TOKEN,
});
