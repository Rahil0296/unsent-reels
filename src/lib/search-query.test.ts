import { describe, expect, it } from 'vitest';
import { escapeLikePattern, sanitizeSearchQuery, SEARCH_QUERY_MAX_LENGTH } from './search-query';

describe('sanitizeSearchQuery — raw ?q= param → safe term', () => {
  it('passes ordinary names through, trimmed', () => {
    expect(sanitizeSearchQuery('Alex')).toBe('Alex');
    expect(sanitizeSearchQuery('  maría  ')).toBe('maría');
  });

  it('treats absent and repeated params as no search', () => {
    expect(sanitizeSearchQuery(undefined)).toBe('');
    expect(sanitizeSearchQuery(['a', 'b'])).toBe('');
  });

  it('strips control characters, including newlines (single-line field)', () => {
    expect(sanitizeSearchQuery('al\x00ex\n\x9f')).toBe('alex');
  });

  it('strips * (PostgREST rewrites unescaped * to the % wildcard)', () => {
    expect(sanitizeSearchQuery('*alex*')).toBe('alex');
    expect(sanitizeSearchQuery('***')).toBe('');
  });

  it('collapses runs of whitespace', () => {
    expect(sanitizeSearchQuery('mr \t  smith')).toBe('mr smith');
  });

  it('keeps LIKE wildcards for escapeLikePattern to handle', () => {
    // Sanitization must not eat % or _ — names like "mr_x" are searchable.
    expect(sanitizeSearchQuery('mr_x')).toBe('mr_x');
    expect(sanitizeSearchQuery('100%')).toBe('100%');
  });

  it('caps the term length', () => {
    const long = 'a'.repeat(SEARCH_QUERY_MAX_LENGTH + 50);
    expect(sanitizeSearchQuery(long)).toHaveLength(SEARCH_QUERY_MAX_LENGTH);
  });
});

describe('escapeLikePattern — term matches literally inside %term%', () => {
  it('escapes LIKE wildcards and the escape char itself', () => {
    expect(escapeLikePattern('100%')).toBe('100\\%');
    expect(escapeLikePattern('mr_x')).toBe('mr\\_x');
    expect(escapeLikePattern('a\\b')).toBe('a\\\\b');
  });

  it('leaves ordinary text untouched', () => {
    expect(escapeLikePattern('Alex')).toBe('Alex');
  });
});
