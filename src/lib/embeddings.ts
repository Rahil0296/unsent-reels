/**
 * embeddings.ts — Gemini text embeddings for semantic search.
 *
 * What: turns confession text into 768-dim unit vectors (documents at
 * approval time, search terms at query time) for pgvector cosine search.
 *
 * Why 768 dims: pgvector's HNSW index tops out at 2000 dims for the vector
 * type, so the model's 3072-dim default is un-indexable. The model is
 * MRL-trained, so requesting 768 directly is quality-preserving — but only
 * the full 3072-dim output is guaranteed unit-length, so every vector is
 * renormalized here before it touches cosine math.
 *
 * Why asymmetric task types: documents embed as RETRIEVAL_DOCUMENT and
 * queries as RETRIEVAL_QUERY — same model, different projections, tuned so
 * that short queries land near the long documents that answer them.
 *
 * Security notes:
 * - Embeddings are not a prompt surface: the model returns numbers, not
 *   instructions, so the moderation module's injection hardening is not
 *   needed here. User text still goes to the same external API it already
 *   goes to for moderation — no new data flow.
 * - Treat the API's output as untrusted anyway (house rule): the response
 *   is Zod-validated (shape, exact length, finite numbers) before use.
 * - Fail-degraded, never fail-closed: every failure path returns null and
 *   logs a code (never content). A null embedding means the post is simply
 *   invisible to the semantic leg until the backfill sweep re-embeds it —
 *   publication is never blocked, search falls back to lexical.
 * - No direct `import 'server-only'` so Vitest can import the module (same
 *   pattern as moderation.ts): the protection is inherited through
 *   `@/lib/env`, which is server-only — any client-component import of this
 *   module still fails the build.
 */
import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import { env } from '@/lib/env';

/** Pinned embedding model (free tier, same key as moderation). */
export const EMBEDDING_MODEL = 'gemini-embedding-001';

/** Must match the vector(768) column and index in migration 0007. */
export const EMBEDDING_DIM = 768;

/** Hard ceiling on how long we wait for the embedding API. */
export const EMBEDDING_TIMEOUT_MS = 10_000;

/** Exact-length, all-finite vector — anything else is a broken response. */
const embeddingValuesSchema = z.array(z.number().finite()).length(EMBEDDING_DIM);

/** Lazy singleton so importing this module has no side effects. */
let client: GoogleGenAI | null = null;
function getClient(): GoogleGenAI {
  if (client === null) {
    client = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
  }
  return client;
}

class EmbeddingTimeoutError extends Error {
  constructor() {
    super('embedding call exceeded deadline');
    this.name = 'EmbeddingTimeoutError';
  }
}

/**
 * Backstop deadline (mirrors moderation.ts): the SDK also receives an
 * AbortSignal, but this race guarantees a return within the deadline even
 * if the SDK ignores it.
 */
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new EmbeddingTimeoutError()), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/**
 * Scale a vector to unit length so cosine distance behaves. Returns null
 * for degenerate input (zero vector, overflow) — callers treat that like
 * any other embedding failure.
 */
export function normalizeVector(values: number[]): number[] | null {
  let sumOfSquares = 0;
  for (const value of values) {
    sumOfSquares += value * value;
  }
  const norm = Math.sqrt(sumOfSquares);
  if (!Number.isFinite(norm) || norm === 0) return null;
  return values.map((value) => value / norm);
}

/**
 * The exact text a document embedding represents: the confession as the
 * card renders it ("to {name},\n{message}") — the same composition the
 * moderation classifier sees, so all three systems agree on what a post IS.
 */
export function buildEmbeddingText(recipientName: string, message: string): string {
  return `to ${recipientName},\n${message}`;
}

type EmbeddingTaskType = 'RETRIEVAL_DOCUMENT' | 'RETRIEVAL_QUERY';

/**
 * Shared call path. Never throws — every failure (timeout, API error,
 * malformed response, degenerate vector) logs a code and returns null.
 */
async function embedText(text: string, taskType: EmbeddingTaskType): Promise<number[] | null> {
  let response: Awaited<ReturnType<GoogleGenAI['models']['embedContent']>>;
  try {
    response = await withTimeout(
      getClient().models.embedContent({
        model: EMBEDDING_MODEL,
        contents: text,
        config: {
          taskType,
          outputDimensionality: EMBEDDING_DIM,
          abortSignal: AbortSignal.timeout(EMBEDDING_TIMEOUT_MS),
        },
      }),
      EMBEDDING_TIMEOUT_MS,
    );
  } catch (error: unknown) {
    const isTimeout =
      error instanceof EmbeddingTimeoutError ||
      (error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError'));
    console.error(`[embeddings] ${taskType} call failed: ${isTimeout ? 'timeout' : 'api_error'}`);
    return null;
  }

  const parsed = embeddingValuesSchema.safeParse(response.embeddings?.[0]?.values);
  if (!parsed.success) {
    console.error(`[embeddings] ${taskType} response failed validation`);
    return null;
  }

  const unit = normalizeVector(parsed.data);
  if (unit === null) {
    console.error(`[embeddings] ${taskType} response was a degenerate vector`);
  }
  return unit;
}

/** Embed a post for storage. Null ⇒ leave the column null; backfill retries. */
export function embedDocument(recipientName: string, message: string): Promise<number[] | null> {
  return embedText(buildEmbeddingText(recipientName, message), 'RETRIEVAL_DOCUMENT');
}

/** Embed a search term. Null ⇒ the caller degrades to lexical-only search. */
export function embedQuery(term: string): Promise<number[] | null> {
  return embedText(term, 'RETRIEVAL_QUERY');
}
