/**
 * backfill-embeddings.mjs — embed approved posts that have no embedding yet.
 *
 * Usage (from the repo root, .env.local present):
 *   npm run backfill:embeddings
 *
 * When to run: once after applying migration 0007 (embeds the pre-existing
 * wall), and any time after an embedding outage — the approval pipeline
 * leaves `embedding` null on failure and this sweep picks those rows up.
 * Safe to re-run at any time: it only ever touches approved rows where
 * embedding is null, so a second pass is a no-op.
 *
 * Why standalone (not importing src/lib/embeddings.ts): the app modules sit
 * behind the `@/` path alias and a server-only guard chain that plain Node
 * cannot load. The model/dimension constants and the normalization step are
 * mirrored here — KEEP THEM IN SYNC with src/lib/embeddings.ts.
 *
 * Free-tier pacing: one embedding call per row with a fixed delay between
 * calls, staying far under the free-tier requests-per-minute ceiling.
 */
import { readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { GoogleGenAI } from '@google/genai';
import { createClient } from '@supabase/supabase-js';

// ── Constants mirrored from src/lib/embeddings.ts ───────────────────────────
const EMBEDDING_MODEL = 'gemini-embedding-001';
const EMBEDDING_DIM = 768;

/** Pause between Gemini calls (free-tier RPM headroom). */
const DELAY_MS = 1_500;

/** Rows fetched per sweep iteration. */
const BATCH_SIZE = 100;

// ── Env: prefer real env vars, fall back to .env.local ──────────────────────
function loadEnv(name) {
  if (process.env[name]) return process.env[name];
  try {
    const line = readFileSync('.env.local', 'utf8')
      .split(/\r?\n/)
      .find((l) => l.startsWith(`${name}=`));
    if (line) return line.slice(name.length + 1).trim();
  } catch {
    // fall through to the error below
  }
  console.error(`Missing ${name} (set it in the environment or .env.local)`);
  process.exit(1);
}

const supabase = createClient(
  loadEnv('NEXT_PUBLIC_SUPABASE_URL'),
  loadEnv('SUPABASE_SERVICE_ROLE_KEY'),
);
const gemini = new GoogleGenAI({ apiKey: loadEnv('GEMINI_API_KEY') });

/** Mirrors normalizeVector in src/lib/embeddings.ts. */
function normalizeVector(values) {
  const norm = Math.sqrt(values.reduce((sum, v) => sum + v * v, 0));
  if (!Number.isFinite(norm) || norm === 0) return null;
  return values.map((v) => v / norm);
}

/** Embed one post's text; returns a unit vector or null (logged) on failure. */
async function embed(recipientName, message) {
  const response = await gemini.models.embedContent({
    model: EMBEDDING_MODEL,
    // Mirrors buildEmbeddingText in src/lib/embeddings.ts.
    contents: `to ${recipientName},\n${message}`,
    config: { taskType: 'RETRIEVAL_DOCUMENT', outputDimensionality: EMBEDDING_DIM },
  });
  const values = response.embeddings?.[0]?.values;
  if (!Array.isArray(values) || values.length !== EMBEDDING_DIM || !values.every(Number.isFinite)) {
    return null;
  }
  return normalizeVector(values);
}

let embedded = 0;
let failed = 0;

// Sweep until a fetch returns no rows. Failed rows stay null and are NOT
// retried within one run (they'd loop forever on a systematic failure) —
// re-run the script to retry them.
const failedIds = new Set();
for (;;) {
  const { data: rows, error } = await supabase
    .from('posts')
    .select('id, recipient_name, message')
    .eq('status', 'approved')
    .is('embedding', null)
    .order('created_at', { ascending: true })
    .limit(BATCH_SIZE);
  if (error) {
    console.error(`fetch failed: ${error.code} ${error.message}`);
    process.exit(1);
  }
  const pending = rows.filter((row) => !failedIds.has(row.id));
  if (pending.length === 0) break;

  for (const row of pending) {
    let vector = null;
    try {
      vector = await embed(row.recipient_name, row.message);
    } catch (err) {
      console.error(`embed failed for ${row.id}: ${err instanceof Error ? err.name : 'error'}`);
    }
    if (vector === null) {
      failed += 1;
      failedIds.add(row.id);
    } else {
      const { error: updateError } = await supabase
        .from('posts')
        .update({ embedding: vector })
        .eq('id', row.id);
      if (updateError) {
        console.error(`update failed for ${row.id}: ${updateError.code}`);
        failed += 1;
        failedIds.add(row.id);
      } else {
        embedded += 1;
      }
    }
    await sleep(DELAY_MS);
  }
}

console.log(
  `done: ${embedded} embedded, ${failed} failed${failed > 0 ? ' (re-run to retry)' : ''}`,
);
