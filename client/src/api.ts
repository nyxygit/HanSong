/**
 * Thin API client for the HanSong backend.
 * In development, requests go through the Vite dev proxy (/api -> localhost:4000).
 * In production, set VITE_API_URL to the deployed backend's base URL
 * (e.g. https://hansong-api.onrender.com). When unset, requests use the
 * same origin (useful when the backend serves the client or is proxied).
 */

// Base URL for the backend. Trailing slash is stripped.
const API_BASE = (import.meta.env.VITE_API_URL as string | undefined)
  ?.replace(/\/+$/, '') ?? '';

export interface UserProfile {
  id: string;
  spotify_id: string;
  display_name: string | null;
  email: string | null;
  token_expires_at: string | null;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}/api${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...init,
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error((body as { error?: string }).error ?? `Request failed (${res.status})`);
  }
  return (await res.json()) as T;
}

export interface Song {
  id: string;
  spotify_track_id: string;
  title: string;
  artist: string;
  album: string | null;
  duration_ms: number | null;
  image_url: string | null;
}

export interface LyricLine {
  time: number | null;
  text: string;
  /** English translation of the line (may be null/undefined if unavailable). */
  translation?: string | null;
}

export interface LyricsResult {
  synced: boolean;
  source: 'lrclib' | 'plain';
  lines: LyricLine[];
}

export const api = {
  /** Redirect the browser to Spotify's authorize endpoint. */
  login() {
    window.location.href = `${API_BASE}/api/auth/login`;
  },

  /** Resolve the current user from the signed session cookie. */
  getSession() {
    return request<UserProfile>('/auth/session');
  },

  getMe(spotifyId: string) {
    return request<UserProfile>(`/auth/me?spotifyId=${encodeURIComponent(spotifyId)}`);
  },

  /** Fetch the current Spotify access token (refreshing if expired). */
  getToken(spotifyId: string) {
    return request<{ accessToken: string; expiresIn?: number }>(
      `/auth/token?spotifyId=${encodeURIComponent(spotifyId)}`
    );
  },

  refresh(spotifyId: string) {
    return request<{ accessToken: string; expiresIn: number }>('/auth/refresh', {
      method: 'POST',
      body: JSON.stringify({ spotifyId }),
    });
  },

  /** Resolve a Spotify track by ID and store it (returns the song record). */
  getSong(spotifyTrackId: string, spotifyId: string) {
    return request<Song>(
      `/songs/${encodeURIComponent(spotifyTrackId)}?spotifyId=${encodeURIComponent(spotifyId)}`
    );
  },

  /** Skip to the next track in the user's playback queue. */
  next(spotifyId: string) {
    return request<{ ok: boolean }>('/songs/player/next', {
      method: 'POST',
      body: JSON.stringify({ spotifyId }),
    });
  },

  /** Go back to the previous track in the user's playback queue. */
  previous(spotifyId: string) {
    return request<{ ok: boolean }>('/songs/player/previous', {
      method: 'POST',
      body: JSON.stringify({ spotifyId }),
    });
  },

  /** Make the HanSong player the active Spotify device. */
  activatePlayer(spotifyId: string, deviceId: string) {
    return request<{ ok: boolean }>('/songs/player/activate', {
      method: 'POST',
      body: JSON.stringify({ spotifyId, deviceId }),
    });
  },

  /** Fetch synced lyrics for a track (falls back to plain text). */
  getLyrics(spotifyTrackId: string, spotifyId: string) {
    return request<LyricsResult>(
      `/songs/${encodeURIComponent(spotifyTrackId)}/lyrics?spotifyId=${encodeURIComponent(spotifyId)}`
    );
  },

  /** Translate an array of Chinese words to English (for word breakdown). */
  translateWords(words: string[]) {
    return request<{ translations: string[] }>('/songs/translate/words', {
      method: 'POST',
      body: JSON.stringify({ words }),
    });
  },
};
