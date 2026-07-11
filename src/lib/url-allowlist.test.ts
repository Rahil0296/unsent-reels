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
  it('accepts Instagram reels on both hostnames', () => {
    expect(expectOk('https://www.instagram.com/reel/DAbC123_xy-/')).toEqual({
      ok: true,
      normalizedUrl: 'https://www.instagram.com/reel/DAbC123_xy-/',
      platform: 'instagram',
    });
    expect(expectOk('https://instagram.com/reel/DAbC123').platform).toBe('instagram');
  });

  it('accepts YouTube Shorts on both hostnames', () => {
    expect(expectOk('https://www.youtube.com/shorts/dQw4w9WgXcQ')).toEqual({
      ok: true,
      normalizedUrl: 'https://www.youtube.com/shorts/dQw4w9WgXcQ',
      platform: 'youtube',
    });
    expect(expectOk('https://youtube.com/shorts/dQw4w9WgXcQ').platform).toBe('youtube');
  });

  it('accepts youtu.be share links', () => {
    expect(expectOk('https://youtu.be/dQw4w9WgXcQ')).toEqual({
      ok: true,
      normalizedUrl: 'https://youtu.be/dQw4w9WgXcQ',
      platform: 'youtube',
    });
  });

  it('accepts TikTok video, /t/ share, and vm.tiktok.com links', () => {
    expect(expectOk('https://www.tiktok.com/@some.user_name/video/7301234567890123456')).toEqual({
      ok: true,
      normalizedUrl: 'https://www.tiktok.com/@some.user_name/video/7301234567890123456',
      platform: 'tiktok',
    });
    expect(expectOk('https://tiktok.com/@user/video/123456').platform).toBe('tiktok');
    expect(expectOk('https://www.tiktok.com/t/ZT8SnPq4X/').platform).toBe('tiktok');
    expect(expectOk('https://vm.tiktok.com/ZM8abcdEF/').platform).toBe('tiktok');
  });

  it('strips query params and fragments (tracking removal)', () => {
    expect(
      expectOk('https://www.instagram.com/reel/ABC123/?igsh=tracking&utm_source=x#comments')
        .normalizedUrl,
    ).toBe('https://www.instagram.com/reel/ABC123/');
    expect(expectOk('https://youtu.be/dQw4w9WgXcQ?si=share_junk').normalizedUrl).toBe(
      'https://youtu.be/dQw4w9WgXcQ',
    );
  });

  it('normalizes uppercase scheme and hostname', () => {
    expect(expectOk('HTTPS://WWW.INSTAGRAM.COM/reel/ABC123').normalizedUrl).toBe(
      'https://www.instagram.com/reel/ABC123',
    );
  });

  it('tolerates surrounding whitespace', () => {
    expect(expectOk('  https://youtu.be/dQw4w9WgXcQ  ').platform).toBe('youtube');
  });

  it('derives platform from hostname, never from the caller', () => {
    // There is no way to pass a platform in — the type system enforces it —
    // but assert the derivation is per-host, not global.
    expect(expectOk('https://vm.tiktok.com/ABC123').platform).toBe('tiktok');
    expect(expectOk('https://youtu.be/dQw4w9WgXcQ').platform).toBe('youtube');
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

  it('rejects hosts outside the allowlist, including lookalikes', () => {
    expectFail('https://evil.com/reel/ABC123', 'host_not_allowed');
    expectFail('https://instagram.com.evil.com/reel/ABC123', 'host_not_allowed'); // suffix trick
    expectFail('https://sub.instagram.com/reel/ABC123', 'host_not_allowed'); // subdomain
    expectFail('https://www.instagram.com./reel/ABC123', 'host_not_allowed'); // trailing-dot FQDN
    expectFail('https://m.tiktok.com/@user/video/123', 'host_not_allowed'); // not allowlisted
  });

  it('rejects wrong paths on allowed hosts', () => {
    expectFail('https://www.instagram.com/stories/someuser/123', 'path_not_allowed');
    expectFail('https://www.instagram.com/reel/', 'path_not_allowed'); // missing id
    expectFail('https://www.instagram.com/', 'path_not_allowed');
    expectFail('https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'path_not_allowed'); // not a Short
    expectFail('https://www.youtube.com/shorts/', 'path_not_allowed');
    expectFail('https://www.tiktok.com/@user/photo/123456', 'path_not_allowed'); // photos excluded
    expectFail('https://www.tiktok.com/@user', 'path_not_allowed');
    expectFail('https://youtu.be/', 'path_not_allowed');
  });

  it('rejects path traversal and encoded junk in ids', () => {
    expectFail('https://www.instagram.com/reel/../admin', 'path_not_allowed');
    expectFail('https://www.instagram.com/reel/ABC%2F123', 'path_not_allowed');
    expectFail('https://youtu.be/dQw4w9WgXcQ/extra', 'path_not_allowed');
  });
});
