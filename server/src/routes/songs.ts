import { Router } from 'express';
import { pool } from '../db.js';
import { getLyrics } from '../services/lyrics.js';
import { translateToEnglish } from '../services/translation.js';
import {
  getTrack,
  nextTrack,
  previousTrack,
  transferPlayback,
} from '../services/spotify.js';

export const songsRouter = Router();

/**
 * Resolve the current user's access token from the DB by spotify_id.
 * Returns null if the user has no stored token.
 */
async function getAccessToken(spotifyId: string): Promise<string | null> {
  const result = await pool.query(
    `SELECT access_token FROM users WHERE spotify_id = $1`,
    [spotifyId]
  );
  return result.rows[0]?.access_token ?? null;
}

/**
 * POST /api/songs/translate/words
 * Translates an array of Chinese words to English (for the per-line word
 * breakdown view). Body: { words: string[] }
 */
songsRouter.post('/translate/words', async (req, res) => {
  const { words } = req.body as { words?: string[] };
  if (!Array.isArray(words)) {
    return res.status(400).json({ error: 'words array is required' });
  }
  try {
    const translations: string[] = [];
    for (const word of words) {
      translations.push(await translateToEnglish(word));
    }
    res.json({ translations });
  } catch (err) {
    console.error('[songs/translate/words] error:', err);
    res.status(500).json({ error: 'Failed to translate words' });
  }
});

/**
 * GET /api/songs/:spotifyTrackId/lyrics
 * Returns synced lyrics for a track (fetched from LRCLIB, cached in Redis and
 * stored on the song record). Falls back to plain-text lyrics when no synced
 * version exists. Requires ?spotifyId=... to authorize.
 */
songsRouter.get('/:spotifyTrackId/lyrics', async (req, res) => {
  const { spotifyTrackId } = req.params;
  const spotifyId = req.query.spotifyId as string | undefined;

  if (!spotifyId) {
    return res.status(400).json({ error: 'spotifyId query param required' });
  }

  try {
    // Look up the stored song (title/artist/duration) to query LRCLIB.
    const songResult = await pool.query(
      `SELECT id, spotify_track_id, title, artist, duration_ms, synced_lyrics, lyrics_source
       FROM songs WHERE spotify_track_id = $1`,
      [spotifyTrackId]
    );
    const song = songResult.rows[0];

    // If we already have stored lyrics WITH translations, return them.
    const storedLines = song?.synced_lyrics as
      | { time: number | null; text: string; translation?: string | null }[]
      | null;
    const hasTranslations =
      Array.isArray(storedLines) &&
      storedLines.length > 0 &&
      storedLines.every((l) => 'translation' in l);

    if (song?.synced_lyrics && hasTranslations) {
      return res.json({
        synced: song.lyrics_source === 'lrclib',
        source: song.lyrics_source ?? 'lrclib',
        lines: song.synced_lyrics,
      });
    }

    // Resolve the track if we don't have it stored yet.
    let title = song?.title;
    let artist = song?.artist;
    let durationMs = song?.duration_ms;

    if (!title || !artist) {
      const accessToken = await getAccessToken(spotifyId);
      if (!accessToken) {
        return res.status(401).json({ error: 'No access token for user' });
      }
      const track = await getTrack(accessToken, spotifyTrackId);
      title = track.name;
      artist = track.artists.map((a) => a.name).join(', ');
      durationMs = track.duration_ms;

      // Store the resolved track so subsequent calls are fast.
      await pool.query(
        `INSERT INTO songs (spotify_track_id, title, artist, duration_ms)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (spotify_track_id)
         DO UPDATE SET title = EXCLUDED.title, artist = EXCLUDED.artist,
           duration_ms = EXCLUDED.duration_ms`,
        [spotifyTrackId, title, artist, durationMs]
      );
    }

    const lyrics = await getLyrics(title, artist, durationMs);

    // Persist lyrics on the song record for fast future loads.
    await pool.query(
      `UPDATE songs SET synced_lyrics = $1, lyrics_source = $2
       WHERE spotify_track_id = $3`,
      [JSON.stringify(lyrics.lines), lyrics.source, spotifyTrackId]
    );

    res.json(lyrics);
  } catch (err) {
    console.error('[songs/lyrics] error:', err);
    res.status(500).json({ error: 'Failed to load lyrics' });
  }
});

/**
 * GET /api/songs/:spotifyTrackId
 * Resolves a Spotify track by its ID, stores it in the `songs` table if new,
 * and returns the stored song record. Requires ?spotifyId=... to authorize.
 */
songsRouter.get('/:spotifyTrackId', async (req, res) => {
  const { spotifyTrackId } = req.params;
  const spotifyId = req.query.spotifyId as string | undefined;

  if (!spotifyId) {
    return res.status(400).json({ error: 'spotifyId query param required' });
  }

  try {
    // Return the cached song if we already have it.
    const cached = await pool.query(
      `SELECT id, spotify_track_id, title, artist, album, duration_ms, image_url
       FROM songs WHERE spotify_track_id = $1`,
      [spotifyTrackId]
    );
    if (cached.rows[0]) {
      return res.json(cached.rows[0]);
    }

    const accessToken = await getAccessToken(spotifyId);
    if (!accessToken) {
      return res.status(401).json({ error: 'No access token for user' });
    }

    const track = await getTrack(accessToken, spotifyTrackId);

    const inserted = await pool.query(
      `INSERT INTO songs (spotify_track_id, title, artist, album, duration_ms, image_url)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (spotify_track_id)
       DO UPDATE SET
         title = EXCLUDED.title,
         artist = EXCLUDED.artist,
         album = EXCLUDED.album,
         duration_ms = EXCLUDED.duration_ms,
         image_url = EXCLUDED.image_url
       RETURNING id, spotify_track_id, title, artist, album, duration_ms, image_url`,
      [
        track.id,
        track.name,
        track.artists.map((a) => a.name).join(', '),
        track.album.name,
        track.duration_ms,
        track.album.images[0]?.url ?? null,
      ]
    );

    res.json(inserted.rows[0]);
  } catch (err) {
    console.error('[songs] error:', err);
    res.status(500).json({ error: 'Failed to resolve song' });
  }
});

/**
 * POST /api/songs/player/next
 * Skips to the next track. Body: { spotifyId }
 */
songsRouter.post('/player/next', async (req, res) => {
  const { spotifyId } = req.body as { spotifyId?: string };
  if (!spotifyId) {
    return res.status(400).json({ error: 'spotifyId is required' });
  }
  try {
    const accessToken = await getAccessToken(spotifyId);
    if (!accessToken) {
      return res.status(401).json({ error: 'No access token for user' });
    }
    await nextTrack(accessToken);
    res.json({ ok: true });
  } catch (err) {
    console.error('[songs/next] error:', err);
    res.status(500).json({ error: 'Failed to skip to next track' });
  }
});

/**
 * POST /api/songs/player/previous
 * Goes back to the previous track. Body: { spotifyId }
 */
songsRouter.post('/player/previous', async (req, res) => {
  const { spotifyId } = req.body as { spotifyId?: string };
  if (!spotifyId) {
    return res.status(400).json({ error: 'spotifyId is required' });
  }
  try {
    const accessToken = await getAccessToken(spotifyId);
    if (!accessToken) {
      return res.status(401).json({ error: 'No access token for user' });
    }
    await previousTrack(accessToken);
    res.json({ ok: true });
  } catch (err) {
    console.error('[songs/previous] error:', err);
    res.status(500).json({ error: 'Failed to go to previous track' });
  }
});

/**
 * POST /api/songs/player/activate
 * Transfers playback to the given device so the HanSong player becomes the
 * active Spotify device. Body: { spotifyId, deviceId }
 */
songsRouter.post('/player/activate', async (req, res) => {
  const { spotifyId, deviceId } = req.body as {
    spotifyId?: string;
    deviceId?: string;
  };
  if (!spotifyId || !deviceId) {
    return res.status(400).json({ error: 'spotifyId and deviceId are required' });
  }
  try {
    const accessToken = await getAccessToken(spotifyId);
    if (!accessToken) {
      return res.status(401).json({ error: 'No access token for user' });
    }
    await transferPlayback(accessToken, deviceId);
    res.json({ ok: true });
  } catch (err) {
    console.error('[songs/activate] error:', err);
    res.status(500).json({ error: 'Failed to activate player device' });
  }
});
