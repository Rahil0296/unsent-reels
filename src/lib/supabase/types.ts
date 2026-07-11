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

/** Derived server-side from the URL hostname — never client-supplied. */
export type Platform = 'instagram' | 'tiktok' | 'youtube';

/** JSON as Postgres jsonb can represent it. */
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

interface PostRow {
  id: string;
  created_at: string;
  reel_url: string;
  platform: Platform;
  message: string;
  status: PostStatus;
  moderation: Json | null;
  preview: Json | null;
  submitted_ip_hash: string | null;
}

/** Fields the database fills in itself are optional on insert. */
interface PostInsert {
  id?: string;
  created_at?: string;
  reel_url: string;
  platform: Platform;
  message: string;
  status?: PostStatus;
  moderation?: Json | null;
  preview?: Json | null;
  submitted_ip_hash?: string | null;
}

/**
 * Shape supabase-js expects for its `createClient<Database>()` generic.
 * The empty collections are required by the generic even though unused.
 */
export interface Database {
  public: {
    Tables: {
      posts: {
        Row: PostRow;
        Insert: PostInsert;
        Update: Partial<PostInsert>;
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: Record<string, never>;
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
}
