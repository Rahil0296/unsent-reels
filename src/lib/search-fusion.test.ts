import { describe, expect, it } from 'vitest';
import { RRF_K, rrfFuse } from './search-fusion';

type Doc = { id: string; label?: string };
const byId = (doc: Doc) => doc.id;
const d = (id: string, label?: string): Doc => ({ id, label });

describe('rrfFuse — reciprocal rank fusion', () => {
  it('returns empty for no legs or empty legs', () => {
    expect(rrfFuse([], byId)).toEqual([]);
    expect(rrfFuse([[], []], byId)).toEqual([]);
  });

  it('preserves a single leg in its original order', () => {
    const leg = [d('a'), d('b'), d('c')];
    expect(rrfFuse([leg], byId).map(byId)).toEqual(['a', 'b', 'c']);
  });

  it('ranks a document found in both legs above single-leg documents', () => {
    // b is rank 2 in both legs; a and c are rank 1 in one leg each.
    // 1/(k+2) + 1/(k+2) > 1/(k+1) for k = 60, so consensus wins.
    const fused = rrfFuse(
      [
        [d('a'), d('b')],
        [d('c'), d('b')],
      ],
      byId,
    );
    expect(fused.map(byId)).toEqual(['b', 'a', 'c']);
  });

  it('deduplicates by id, keeping the earliest leg’s item instance', () => {
    const fused = rrfFuse([[d('x', 'from-lexical')], [d('x', 'from-semantic')]], byId);
    expect(fused).toHaveLength(1);
    expect(fused[0].label).toBe('from-lexical');
  });

  it('computes the textbook RRF score (verifiable by hand at k = 0)', () => {
    // k = 0: rank 1 scores 1, rank 2 scores 0.5. a: 1 + 0.5 = 1.5, b: 0.5 + 1 = 1.5
    // — a tie, broken by id. With a third doc: c at rank 3 in one leg = 1/3.
    const fused = rrfFuse(
      [
        [d('b'), d('a'), d('c')],
        [d('a'), d('b')],
      ],
      byId,
      0,
    );
    expect(fused.map(byId)).toEqual(['a', 'b', 'c']);
  });

  it('breaks exact ties deterministically by id, regardless of leg order', () => {
    const legsOneWay: Doc[][] = [[d('zed')], [d('alpha')]];
    const legsOtherWay: Doc[][] = [[d('alpha')], [d('zed')]];
    expect(rrfFuse(legsOneWay, byId).map(byId)).toEqual(['alpha', 'zed']);
    expect(rrfFuse(legsOtherWay, byId).map(byId)).toEqual(['alpha', 'zed']);
  });

  it('exports the literature-standard k', () => {
    expect(RRF_K).toBe(60);
  });
});
