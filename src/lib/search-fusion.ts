/**
 * search-fusion.ts — reciprocal rank fusion for hybrid search.
 *
 * What: merges the ranked result lists of the two search legs (lexical
 * recipient-name matching and semantic embedding similarity) into one
 * relevance-ranked list.
 *
 * Why RRF: the legs score in incomparable units (trigram matches have no
 * score at all — they are recency-ordered; cosine distance lives in [0, 2]),
 * so scores cannot be averaged. RRF only uses each document's RANK within
 * each leg: score(d) = Σ over legs 1 / (k + rank). A document that appears
 * in both legs accumulates from both, which is exactly the hybrid intuition
 * ("lexically AND semantically relevant beats either alone").
 *
 * Why k = 60: the standard constant from the original RRF literature —
 * large enough that rank differences deep in a list barely matter, small
 * enough that the top ranks dominate. Exported so tests and future tuning
 * reference one value.
 *
 * Pure logic, no I/O — importable anywhere, unit-tested in isolation.
 */

export const RRF_K = 60;

/**
 * Fuse ranked legs into one list, best fused score first.
 *
 * - Ranks are 1-based positions within each leg (input order = leg order).
 * - A document appearing in several legs is deduplicated by id; the item
 *   instance from the earliest leg that contains it is kept.
 * - Ties are broken by id (ascending) so output is fully deterministic
 *   regardless of leg ordering.
 */
export function rrfFuse<T>(
  legs: readonly (readonly T[])[],
  getId: (item: T) => string,
  k: number = RRF_K,
): T[] {
  const scored = new Map<string, { item: T; score: number }>();

  for (const leg of legs) {
    leg.forEach((item, index) => {
      const id = getId(item);
      const contribution = 1 / (k + index + 1); // index is 0-based; rank is 1-based
      const existing = scored.get(id);
      if (existing === undefined) {
        scored.set(id, { item, score: contribution });
      } else {
        existing.score += contribution;
      }
    });
  }

  return [...scored.entries()]
    .sort((a, b) => b[1].score - a[1].score || (a[0] < b[0] ? -1 : 1))
    .map(([, entry]) => entry.item);
}
