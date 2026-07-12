/**
 * types.ts — hand-written database types for supabase-js.
 *
 * What: Mirrors the schema in supabase/migrations so every query through
 * either client is fully typed (row shapes, insert shapes, enums).
 *
 * Why hand-written: the schema is one small table and migrations are applied
 * manually via the SQL editor, so type codegen tooling would be more moving
 * parts than it saves. If the schema changes, update the migration AND this
 * file together.
 *
 * Security notes: types only — nothing here touches keys or data.
 */

/** Moderation state machine. 'flagged' means "needs human review". */
export type PostStatus = 'pending' | 'approved' | 'rejected' | 'flagged';

/**
 * Derived server-side from the URL hostname — never client-supplied.
 * Instagram-only by owner decision (see DECISIONS.md); migration 0003 narrows
 * the database CHECK constraint to match. Kept as a union type so a future
 * platform is a one-line change here plus a migration.
 */
export type Platform = 'instagram';

/** JSON as Postgres jsonb can represent it. */
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

// NOTE: type aliases (not interfaces) throughout this file. supabase-js
// constrains its Database generic with Record<...> shapes, and only type
// aliases receive the implicit index signature that satisfies them —
// interfaces here silently collapse every query type to `never`.
type PostRow = {
  id: string;
  created_at: string;
  reel_url: string;
  platform: Platform;
  recipient_name: string;
  message: string;
  status: PostStatus;
  moderation: Json | null;
  preview: Json | null;
  submitted_ip_hash: string | null;
  // pgvector column (0007). PostgREST serializes vectors as their text
  // form ("[0.1,0.2,…]") on reads; null = not yet embedded.
  embedding: string | null;
};

/** Fields the database fills in itself are optional on insert. */
type PostInsert = {
  id?: string;
  created_at?: string;
  reel_url: string;
  platform: Platform;
  recipient_name: string;
  message: string;
  status?: PostStatus;
  moderation?: Json | null;
  preview?: Json | null;
  submitted_ip_hash?: string | null;
  // Written as number[] by the embed pipeline; PostgREST casts to vector.
  embedding?: string | number[] | null;
};

/**
 * Row shape returned by the semantic search functions (migration 0007):
 * the public feed columns plus cosine distance (smaller = closer).
 */
export type MatchedPostRow = {
  id: string;
  created_at: string;
  reel_url: string;
  platform: Platform;
  recipient_name: string;
  message: string;
  distance: number;
};

/**
 * Shape supabase-js expects for its `createClient<Database>()` generic.
 * The empty collections use the codegen idiom `{ [_ in never]: never }`,
 * which is what the official type generator emits.
 */
export type Database = {
  public: {
    Tables: {
      posts: {
        Row: PostRow;
        Insert: PostInsert;
        Update: Partial<PostInsert>;
        Relationships: [];
      };
    };
    Views: { [_ in never]: never };
    Functions: {
      match_posts: {
        Args: { query_embedding: number[]; match_count: number };
        Returns: MatchedPostRow[];
      };
      post_echoes: {
        Args: { source_id: string; match_count: number };
        Returns: MatchedPostRow[];
      };
    };
    Enums: { [_ in never]: never };
    CompositeTypes: { [_ in never]: never };
  };
};
