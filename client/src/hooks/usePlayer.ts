import { useCallback, useEffect } from 'react';
import { useAuthStore } from '../store/authStore';
import { usePlayerStore, type PlayerStatus } from '../store/playerStore';

export type { PlaybackState } from '../store/playerStore';
export type { PlayerStatus };

/**
 * usePlayer
 * Thin wrapper around the shared player store. All callers share a single
 * Spotify Web Playback SDK player instance and its playback state, so the
 * "Now Playing" view, controls, and lyrics engine all stay in sync.
 *
 * Call `init()` (via App) once the user is authenticated to connect the SDK.
 */
export function usePlayer() {
  const accessToken = useAuthStore((s) => s.accessToken);
  const status = usePlayerStore((s) => s.status);
  const init = usePlayerStore((s) => s.init);
  const connect = usePlayerStore((s) => s.connect);
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const pause = usePlayerStore((s) => s.pause);
  const resume = usePlayerStore((s) => s.resume);
  const seek = usePlayerStore((s) => s.seek);
  const setVolume = usePlayerStore((s) => s.setVolume);
  const next = usePlayerStore((s) => s.next);
  const previous = usePlayerStore((s) => s.previous);

  // Initialize the shared player once we have an access token.
  useEffect(() => {
    if (accessToken) {
      init(accessToken);
    }
  }, [accessToken, init]);

  const connectPlayer = useCallback(() => {
    connect();
  }, [connect]);

  return {
    status,
    connect: connectPlayer,
    togglePlay,
    pause,
    resume,
    seek,
    setVolume,
    next,
    previous,
  };
}
