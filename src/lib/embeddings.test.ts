import { afterEach, describe, expect, it, vi } from 'vitest';

// Mock the Gemini SDK before importing the module under test (same pattern
// as moderation.test.ts). The mock mirrors `models.embedContent`.
const mocks = vi.hoisted(() => ({
  embedContent: vi.fn<(request: Record<string, unknown>) => Promise<unknown>>(),
}));

vi.mock('@google/genai', () => ({
  GoogleGenAI: class {
    models = { embedContent: mocks.embedContent };
  },
}));

// env.ts is server-only and validates real process.env; tests never need it.
vi.mock('@/lib/env', () => ({ env: { GEMINI_API_KEY: 'test-key-not-real' } }));

import {
  buildEmbeddingText,
  EMBEDDING_DIM,
  EMBEDDING_MODEL,
  EMBEDDING_TIMEOUT_MS,
  embedDocument,
  embedQuery,
  normalizeVector,
} from './embeddings';

/** A plausible raw API vector: right length, deliberately NOT unit-norm. */
function rawVector(fill = 1): number[] {
  return new Array<number>(EMBEDDING_DIM).fill(fill);
}

function mockVectorResponse(values: number[]): void {
  mocks.embedContent.mockResolvedValueOnce({ embeddings: [{ values }] });
}

function norm(values: number[]): number {
  return Math.sqrt(values.reduce((sum, value) => sum + value * value, 0));
}

afterEach(() => {
  mocks.embedContent.mockReset();
  vi.useRealTimers();
});

describe('normalizeVector — unit-length guarantee for cosine math', () => {
  it('scales a vector to unit length', () => {
    expect(normalizeVector([3, 4])).toEqual([0.6, 0.8]);
  });

  it('leaves an already-unit vector effectively unchanged', () => {
    const result = normalizeVector([0.6, 0.8]);
    expect(result?.[0]).toBeCloseTo(0.6, 10);
    expect(result?.[1]).toBeCloseTo(0.8, 10);
  });

  it('rejects the zero vector (undefined direction)', () => {
    expect(normalizeVector([0, 0, 0])).toBeNull();
  });
});

describe('buildEmbeddingText — one canonical text per post', () => {
  it('composes the confession exactly as the card renders it', () => {
    expect(buildEmbeddingText('Alex', 'i kept the ticket stub')).toBe(
      'to Alex,\ni kept the ticket stub',
    );
  });
});

describe('embedDocument / embedQuery — request shape', () => {
  it('sends the pinned model, 768 dims, and RETRIEVAL_DOCUMENT for posts', async () => {
    mockVectorResponse(rawVector());
    await embedDocument('Alex', 'some message');
    const request = mocks.embedContent.mock.calls[0][0] as {
      model: string;
      contents: string;
      config: { taskType: string; outputDimensionality: number };
    };
    expect(request.model).toBe(EMBEDDING_MODEL);
    expect(request.contents).toBe('to Alex,\nsome message');
    expect(request.config.taskType).toBe('RETRIEVAL_DOCUMENT');
    expect(request.config.outputDimensionality).toBe(EMBEDDING_DIM);
  });

  it('sends RETRIEVAL_QUERY for search terms (asymmetric embedding)', async () => {
    mockVectorResponse(rawVector());
    await embedQuery('missing someone');
    const request = mocks.embedContent.mock.calls[0][0] as {
      contents: string;
      config: { taskType: string };
    };
    expect(request.contents).toBe('missing someone');
    expect(request.config.taskType).toBe('RETRIEVAL_QUERY');
  });
});

describe('embedText result handling — validate, normalize, never throw', () => {
  it('returns a renormalized unit vector of the right length', async () => {
    mockVectorResponse(rawVector(2)); // norm far from 1
    const vector = await embedQuery('anything');
    expect(vector).toHaveLength(EMBEDDING_DIM);
    expect(norm(vector ?? [])).toBeCloseTo(1, 6);
  });

  it('rejects a wrong-length vector', async () => {
    mockVectorResponse(new Array<number>(EMBEDDING_DIM - 1).fill(1));
    expect(await embedQuery('anything')).toBeNull();
  });

  it('rejects non-finite values', async () => {
    const values = rawVector();
    values[7] = Number.NaN;
    mockVectorResponse(values);
    expect(await embedQuery('anything')).toBeNull();
  });

  it('rejects a response with no embeddings at all', async () => {
    mocks.embedContent.mockResolvedValueOnce({});
    expect(await embedQuery('anything')).toBeNull();
  });

  it('rejects the zero vector', async () => {
    mockVectorResponse(new Array<number>(EMBEDDING_DIM).fill(0));
    expect(await embedQuery('anything')).toBeNull();
  });

  it('returns null (not a throw) when the API rejects', async () => {
    mocks.embedContent.mockRejectedValueOnce(new Error('boom'));
    expect(await embedQuery('anything')).toBeNull();
  });

  it('returns null on timeout when the API hangs', async () => {
    vi.useFakeTimers();
    mocks.embedContent.mockReturnValueOnce(new Promise(() => {})); // never settles
    const pending = embedQuery('anything');
    await vi.advanceTimersByTimeAsync(EMBEDDING_TIMEOUT_MS + 1);
    expect(await pending).toBeNull();
  });
});
