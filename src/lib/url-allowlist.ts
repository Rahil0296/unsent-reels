/**
 * url-allowlist.ts — reel URL validation + normalization.
 *
 * What: Decides whether a submitted link is an acceptable short-form video
 * URL (Instagram Reel, TikTok video, YouTube Short), derives the platform,
 * and returns a normalized URL safe to store and render.
 *
 * Why: The submitted URL is the most attacker-controlled field in the app.
 * Everything downstream (database, feed links, preview fetching) trusts the
 * output of this module, so it is strict by design: exact hostname matching
 * against an allowlist, anchored per-platform path patterns, and full
 * query/fragment stripping.
 *
 * Security notes:
 * - Hostnames are compared EXACTLY (no endsWith), which defeats lookalike
 *   tricks such as `instagram.com.evil.com` or punycode homographs.
 * - URLs carrying credentials (`https://user:pass@host/`) or explicit ports
 *   are rejected outright — legitimate share links never have either.
 * - The normalized URL is REBUILT from parsed parts (`https://` + hostname +
 *   pathname), never echoed from raw input, so query strings, fragments, and
 *   tracking params can't survive into storage.
 * - Pure logic, no secrets, no imports with side effects — safe to unit test
 *   and to reuse for instant client-side form feedback.
 */
import type { Platform } from '@/lib/supabase/types';

/** Generous upper bound; real share links are far shorter. DoS hygiene. */
const MAX_URL_LENGTH = 2048;

interface HostRule {
  platform: Platform;
  /** Anchored pattern the URL path must fully match (query/fragment excluded). */
  pathPattern: RegExp;
}

// Instagram Reels: /reel/{id} where ids are base64url-ish. Trailing slash optional.
const INSTAGRAM_PATH = /^\/reel\/[A-Za-z0-9_-]+\/?$/;

// TikTok full links: /@{username}/video/{numeric id} (usernames allow letters,
// digits, underscore, period). Also /t/{code} share links. Photo posts
// (/@user/photo/...) are deliberately NOT matched — this site is for videos.
const TIKTOK_PATH = /^(?:\/@[A-Za-z0-9._]+\/video\/\d+|\/t\/[A-Za-z0-9]+)\/?$/;

// TikTok mobile share links: a single opaque alphanumeric code.
const TIKTOK_SHORT_PATH = /^\/[A-Za-z0-9]+\/?$/;

// YouTube Shorts: /shorts/{video id}. IDs are 11 chars today; the range
// tolerates format drift without accepting arbitrary paths.
const YOUTUBE_PATH = /^\/shorts\/[A-Za-z0-9_-]{6,20}\/?$/;

// youtu.be share links carry the bare video id as the whole path. The URL
// alone can't prove the video is a Short — accepted as the closest signal
// available (moderation and human review still gate publication).
const YOUTUBE_SHORT_PATH = /^\/[A-Za-z0-9_-]{6,20}\/?$/;

/**
 * The complete set of hostnames this app will ever store or link to.
 * Exact-match lookup — subdomains or lookalikes are not consulted.
 */
const HOST_RULES: ReadonlyMap<string, HostRule> = new Map<string, HostRule>([
  ['www.instagram.com', { platform: 'instagram', pathPattern: INSTAGRAM_PATH }],
  ['instagram.com', { platform: 'instagram', pathPattern: INSTAGRAM_PATH }],
  ['www.tiktok.com', { platform: 'tiktok', pathPattern: TIKTOK_PATH }],
  ['tiktok.com', { platform: 'tiktok', pathPattern: TIKTOK_PATH }],
  ['vm.tiktok.com', { platform: 'tiktok', pathPattern: TIKTOK_SHORT_PATH }],
  ['www.youtube.com', { platform: 'youtube', pathPattern: YOUTUBE_PATH }],
  ['youtube.com', { platform: 'youtube', pathPattern: YOUTUBE_PATH }],
  ['youtu.be', { platform: 'youtube', pathPattern: YOUTUBE_SHORT_PATH }],
]);

/** Machine-readable failure reasons (safe to map to user-facing hints). */
export type ReelUrlError =
  | 'empty'
  | 'too_long'
  | 'unparseable'
  | 'not_https'
  | 'has_credentials'
  | 'has_port'
  | 'host_not_allowed'
  | 'path_not_allowed';

export type ReelUrlResult =
  { ok: true; normalizedUrl: string; platform: Platform } | { ok: false; reason: ReelUrlError };

/**
 * Validate a submitted reel URL against the allowlist.
 *
 * On success returns the platform (derived from the hostname — client-supplied
 * platform values are never trusted) and a normalized URL with all query
 * params and fragments stripped.
 */
export function validateReelUrl(raw: string): ReelUrlResult {
  const input = raw.trim();
  if (input.length === 0) return { ok: false, reason: 'empty' };
  if (input.length > MAX_URL_LENGTH) return { ok: false, reason: 'too_long' };

  let url: URL;
  try {
    url = new URL(input);
  } catch {
    return { ok: false, reason: 'unparseable' };
  }

  // WHATWG URL lowercases the scheme and hostname for us.
  if (url.protocol !== 'https:') return { ok: false, reason: 'not_https' };

  // Real share links never carry userinfo or explicit ports; both are classic
  // obfuscation/SSRF tricks, so their mere presence is disqualifying.
  if (url.username !== '' || url.password !== '') return { ok: false, reason: 'has_credentials' };
  if (url.port !== '') return { ok: false, reason: 'has_port' };

  // Exact hostname match. A trailing-dot FQDN ("instagram.com.") or any
  // sub/superdomain simply isn't in the map.
  const rule = HOST_RULES.get(url.hostname);
  if (!rule) return { ok: false, reason: 'host_not_allowed' };

  if (!rule.pathPattern.test(url.pathname)) return { ok: false, reason: 'path_not_allowed' };

  return {
    ok: true,
    // Rebuilt from parsed parts: drops query params (tracking + injection
    // surface) and fragments; guarantees the stored string starts https://.
    normalizedUrl: `https://${url.hostname}${url.pathname}`,
    platform: rule.platform,
  };
}
