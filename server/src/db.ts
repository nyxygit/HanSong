import pg from 'pg';
import { config } from './config.js';

const { Pool } = pg;

/**
 * PostgreSQL connection pool.
 * Used for storing users, songs, verses, and progress.
 */
export const pool = new Pool({
  connectionString: config.database.connectionString,
});

export async function initDb() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      spotify_id TEXT UNIQUE NOT NULL,
      display_name TEXT,
      email TEXT,
      access_token TEXT,
      refresh_token TEXT,
      token_expires_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS songs (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      spotify_track_id TEXT UNIQUE NOT NULL,
      title TEXT NOT NULL,
      artist TEXT NOT NULL,
      album TEXT,
      duration_ms INTEGER,
      image_url TEXT,
      synced_lyrics JSONB,
      lyrics_source TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);

  // Add lyrics columns to existing songs tables (no-op if already present).
  await pool.query(`
    ALTER TABLE songs
      ADD COLUMN IF NOT EXISTS synced_lyrics JSONB,
      ADD COLUMN IF NOT EXISTS lyrics_source TEXT;
  `);
}
