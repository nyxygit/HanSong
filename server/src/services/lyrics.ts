import { redis } from '../redis.js';
import { translateLinesToEnglish } from './translation.js';

/**
 * Lyrics Service.
 * Queries LRCLIB (free, no API key) for synced (LRC) lyrics, parses them into
 * a normalized `[{ time, text }]` array, and falls back to plain-text lyrics
 * when no synced version exists. Each line is also translated to English.
 * Results are cached in Redis.
 */

export interface LyricLine {
  /** Start time in milliseconds, or null for plain-text (unsynced) lines. */
  time: number | null;
  text: string;
  /** English translation of the line (may be null if unavailable). */
  translation: string | null;
}

export interface LyricsResult {
  /** true if lines carry timestamps (synced), false for plain-text fallback. */
  synced: boolean;
  source: 'lrclib' | 'plain';
  lines: LyricLine[];
}

const LRCLIB_API = 'https://lrclib.net/api';

/**
 * Fetch synced lyrics from LRCLIB by track + artist, optionally disambiguating
 * by duration (ms). Returns the raw LRC text or null if not found.
 */
async function fetchLrc(
  trackName: string,
  artistName: string,
  durationMs?: number | null
): Promise<string | null> {
  const params = new URLSearchParams({
    track_name: trackName,
    artist_name: artistName,
  });
  if (durationMs) {
    params.set('duration', String(Math.round(durationMs / 1000)));
  }

  const res = await fetch(`${LRCLIB_API}/get?${params.toString()}`, {
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) {
    // 404 means no synced lyrics found.
    if (res.status === 404) return null;
    throw new Error(`LRCLIB request failed (${res.status})`);
  }

  const data = (await res.json()) as { syncedLyrics?: string | null };
  return data.syncedLyrics || null;
}

/**
 * Parse LRC text into a normalized line array.
 * Handles `[mm:ss.xx]` timestamps (multiple timestamps per line are collapsed
 * into separate lines). Lines without timestamps are treated as plain text.
 */
export function parseLrc(lrc: string): LyricLine[] {
  const lines: LyricLine[] = [];
  const timeTagRe = /\[(\d{1,2}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;

  for (const raw of lrc.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;

    // Collect all timestamps on this line.
    const times: number[] = [];
    let match: RegExpExecArray | null;
    timeTagRe.lastIndex = 0;
    while ((match = timeTagRe.exec(line)) !== null) {
      const min = parseInt(match[1], 10);
      const sec = parseInt(match[2], 10);
      const fracRaw = match[3] ?? '0';
      // Fraction can be 1-3 digits; normalize to milliseconds.
      const frac = parseInt(fracRaw.padEnd(3, '0'), 10);
      times.push(min * 60_000 + sec * 1000 + frac);
    }

    const text = line.replace(timeTagRe, '').trim();
    if (times.length === 0) {
      // Metadata tags like [ti:...], [ar:...] — skip them.
      if (/^\[[a-z]+:/i.test(line)) continue;
      lines.push({ time: null, text, translation: null });
      continue;
    }

    for (const t of times) {
      lines.push({ time: t, text, translation: null });
    }
  }

  return lines.sort((a, b) => (a.time ?? 0) - (b.time ?? 0));
}

/**
 * Fetch lyrics for a track. Tries LRCLIB synced lyrics first; if unavailable,
 * falls back to LRCLIB plain-text lyrics. Caches the result in Redis.
 */
export async function getLyrics(
  trackName: string,
  artistName: string,
  durationMs?: number | null
): Promise<LyricsResult> {
  // v2 includes English translations; bump the version to invalidate old caches.
  const cacheKey = `lyrics:v2:${trackName.toLowerCase()}:${artistName.toLowerCase()}`;

  // Try cache first.
  try {
    const cached = await redis.get(cacheKey);
    if (cached) {
      const parsed = JSON.parse(cached) as LyricsResult;
      // Guard against stale caches without translations.
      if (parsed.lines.every((l) => 'translation' in l)) {
        return parsed;
      }
    }
  } catch {
    // Redis unavailable — continue without cache.
  }

  let result: LyricsResult;

  const syncedLrc = await fetchLrc(trackName, artistName, durationMs);
  if (syncedLrc) {
    const lines = parseLrc(syncedLrc);
    result = { synced: true, source: 'lrclib', lines };
  } else {
    // Fall back to plain-text lyrics (no timestamps).
    const plain = await fetchPlainLyrics(trackName, artistName);
    result = {
      synced: false,
      source: 'plain',
      lines: plain.map((text) => ({ time: null, text, translation: null })),
    };
  }

  // Translate each line to English (cached per-line in Redis).
  const translations = await translateLinesToEnglish(
    result.lines.map((l) => l.text)
  );
  result.lines = result.lines.map((line, i) => ({
    ...line,
    translation: translations[i] ?? null,
  }));

  // Cache for 24h.
  try {
    await redis.set(cacheKey, JSON.stringify(result), { EX: 60 * 60 * 24 });
  } catch {
    // ignore cache write failure
  }

  return result;
}

/**
 * Fetch plain-text lyrics from LRCLIB (unsynced fallback).
 * Returns an array of text lines, or [] if none found.
 */
async function fetchPlainLyrics(
  trackName: string,
  artistName: string
): Promise<string[]> {
  const params = new URLSearchParams({
    track_name: trackName,
    artist_name: artistName,
  });

  const res = await fetch(`${LRCLIB_API}/search?${params.toString()}`, {
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) return [];

  const results = (await res.json()) as {
    plainLyrics?: string | null;
  }[];
  const first = results[0];
  if (!first?.plainLyrics) return [];

  return first.plainLyrics
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
}
