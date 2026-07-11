import { describe, expect, it } from 'vitest';
import { validateReelUrl } from './url-allowlist';

/** Convenience: assert success and return the narrowed result. */
function expectOk(input: string) {
  const result = validateReelUrl(input);
  expect(result, `expected OK for ${input}`).toMatchObject({ ok: true });
  if (!result.ok) throw new Error('unreachable');
  return result;
}

/** Convenience: assert failure with a specific reason. */
function expectFail(input: string, reason: string) {
  const result = validateReelUrl(input);
  expect(result, `expected failure(${reason}) for ${input}`).toEqual({ ok: false, reason });
}

describe('validateReelUrl — valid URLs', () => {
  it('accepts Instagram Reels on both allowed hostnames', () => {
    expect(expectOk('https://www.instagram.com/reel/DAbC123_xy-/')).toEqual({
      ok: true,
      normalizedUrl: 'https://www.instagram.com/reel/DAbC123_xy-/',
      platform: 'instagram',
    });
    expect(expectOk('https://instagram.com/reel/DAbC123')).toEqual({
      ok: true,
      normalizedUrl: 'https://instagram.com/reel/DAbC123',
      platform: 'instagram',
    });
  });

  it('accepts reels with and without a trailing slash', () => {
    expect(expectOk('https://www.instagram.com/reel/ABC123/').normalizedUrl).toBe(
      'https://www.instagram.com/reel/ABC123/',
    );
    expect(expectOk('https://www.instagram.com/reel/ABC123').normalizedUrl).toBe(
      'https://www.instagram.com/reel/ABC123',
    );
  });

  it('strips query params and fragments (tracking removal)', () => {
    expect(
      expectOk('https://www.instagram.com/reel/ABC123/?igsh=tracking&utm_source=x#comments')
        .normalizedUrl,
    ).toBe('https://www.instagram.com/reel/ABC123/');
  });

  it('normalizes uppercase scheme and hostname', () => {
    expect(expectOk('HTTPS://WWW.INSTAGRAM.COM/reel/ABC123').normalizedUrl).toBe(
      'https://www.instagram.com/reel/ABC123',
    );
  });

  it('tolerates surrounding whitespace', () => {
    expect(expectOk('  https://www.instagram.com/reel/ABC123  ').platform).toBe('instagram');
  });
});

describe('validateReelUrl — rejected URLs', () => {
  it('rejects empty and oversized input', () => {
    expectFail('', 'empty');
    expectFail('   ', 'empty');
    expectFail(`https://www.instagram.com/reel/${'a'.repeat(3000)}`, 'too_long');
  });

  it('rejects unparseable input', () => {
    expectFail('not a url', 'unparseable');
    expectFail('www.instagram.com/reel/ABC123', 'unparseable'); // missing scheme
  });

  it('rejects non-https schemes', () => {
    expectFail('http://www.instagram.com/reel/ABC123', 'not_https');
    expectFail('javascript:alert(1)', 'not_https');
    expectFail('ftp://www.instagram.com/reel/ABC123', 'not_https');
  });

  it('rejects embedded credentials and explicit ports', () => {
    expectFail('https://user:pass@www.instagram.com/reel/ABC123', 'has_credentials');
    expectFail('https://user@www.instagram.com/reel/ABC123', 'has_credentials');
    expectFail('https://www.instagram.com:8443/reel/ABC123', 'has_port');
  });

  it('rejects TikTok links (platform no longer supported)', () => {
    expectFail('https://www.tiktok.com/@some.user/video/7301234567890123456', 'host_not_allowed');
    expectFail('https://tiktok.com/@user/video/123456', 'host_not_allowed');
    expectFail('https://www.tiktok.com/t/ZT8SnPq4X/', 'host_not_allowed');
    expectFail('https://vm.tiktok.com/ZM8abcdEF/', 'host_not_allowed');
    expectFail('https://m.tiktok.com/@user/video/123', 'host_not_allowed');
  });

  it('rejects YouTube links (platform no longer supported)', () => {
    expectFail('https://www.youtube.com/shorts/dQw4w9WgXcQ', 'host_not_allowed');
    expectFail('https://youtube.com/shorts/dQw4w9WgXcQ', 'host_not_allowed');
    expectFail('https://youtu.be/dQw4w9WgXcQ', 'host_not_allowed');
    expectFail('https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'host_not_allowed');
  });

  it('rejects hosts outside the allowlist, including lookalikes', () => {
    expectFail('https://evil.com/reel/ABC123', 'host_not_allowed');
    expectFail('https://instagram.com.evil.com/reel/ABC123', 'host_not_allowed'); // suffix trick
    expectFail('https://sub.instagram.com/reel/ABC123', 'host_not_allowed'); // subdomain
    expectFail('https://www.instagram.com./reel/ABC123', 'host_not_allowed'); // trailing-dot FQDN
    expectFail('https://m.instagram.com/reel/ABC123', 'host_not_allowed'); // mobile subdomain
  });

  it('rejects Instagram paths that are not a single Reel', () => {
    expectFail('https://www.instagram.com/stories/someuser/123', 'path_not_allowed');
    expectFail('https://www.instagram.com/p/ABC123/', 'path_not_allowed'); // photo/video post
    expectFail('https://www.instagram.com/reels/ABC123/', 'path_not_allowed'); // /reels/ tab url
    expectFail('https://www.instagram.com/reel/', 'path_not_allowed'); // missing id
    expectFail('https://www.instagram.com/someuser', 'path_not_allowed'); // profile
    expectFail('https://www.instagram.com/', 'path_not_allowed');
  });

  it('rejects path traversal and encoded junk in ids', () => {
    expectFail('https://www.instagram.com/reel/../admin', 'path_not_allowed');
    expectFail('https://www.instagram.com/reel/ABC%2F123', 'path_not_allowed');
    expectFail('https://www.instagram.com/reel/ABC123/extra', 'path_not_allowed');
  });
});
