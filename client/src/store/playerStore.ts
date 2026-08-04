import { create } from 'zustand';
import { useAuthStore } from './authStore';
import { api } from '../api';

/**
 * Spotify Web Playback SDK types (subset we use).
 * The SDK is loaded from https://sdk.scdn.co/spotify-player.js at runtime.
 */
declare global {
  interface Window {
    onSpotifyWebPlaybackSDKReady: () => void;
    Spotify: {
      Player: new (options: {
        name: string;
        getOAuthToken: (cb: (token: string) => void) => void;
        volume?: number;
      }) => SpotifyPlayer;
    };
  }
}

interface SpotifyPlayer {
  connect: () => Promise<boolean>;
  disconnect: () => void;
  addListener: (event: string, cb: (data: unknown) => void) => boolean;
  getCurrentState: () => Promise<PlaybackState | null>;
  togglePlay: () => Promise<void>;
  pause: () => Promise<void>;
  resume: () => Promise<void>;
  seek: (positionMs: number) => Promise<void>;
  setVolume: (volume: number) => Promise<void>;
  getVolume: () => Promise<number>;
}

export interface PlaybackState {
  paused: boolean;
  position: number;
  duration: number;
  track_window: {
    current_track: {
      id: string;
      name: string;
      uri: string;
      artists: { name: string }[];
      album: { name: string; images: { url: string }[] };
    };
  };
}

export interface PlayerStatus {
  isReady: boolean;
  isPlaying: boolean;
  position: number;
  duration: number;
  volume: number;
  currentTrack: {
    id: string;
    name: string;
    uri: string;
    artists: string[];
    albumName: string;
    imageUrl: string | null;
  } | null;
  error: string | null;
}

const SDK_URL = 'https://sdk.scdn.co/spotify-player.js';

interface PlayerState {
  status: PlayerStatus;
  /** Initialize the SDK player (idempotent singleton). */
  init: (accessToken: string) => void;
  connect: () => void;
  togglePlay: () => void;
  pause: () => void;
  resume: () => void;
  seek: (positionMs: number) => void;
  setVolume: (volume: number) => void;
  next: () => Promise<void>;
  previous: () => Promise<void>;
}

// Module-level singleton state (not in the store) so the SDK player is created
// exactly once regardless of how many components call usePlayer().
let player: SpotifyPlayer | null = null;
let sdkReady = false;
let token: string | null = null;
let deviceId: string | null = null;
let activated = false;
let volume = 0.8;
let initialized = false;

// Smooth position tracking. The SDK's player_state_changed fires ~250ms, but
// its position can be stale. We interpolate position locally between updates
// so the karaoke engine stays smooth and responsive.
let lastPosition = 0;
let lastPositionAt = 0;
let positionTimer: ReturnType<typeof setInterval> | null = null;

function startPositionTimer() {
  if (positionTimer) return;
  positionTimer = setInterval(() => {
    const s = usePlayerStore.getState().status;
    if (!s.isPlaying) return;
    const now = Date.now();
    const elapsed = now - lastPositionAt;
    const next = Math.min(lastPosition + elapsed, s.duration || lastPosition + elapsed);
    lastPosition = next;
    lastPositionAt = now;
    usePlayerStore.setState((st) => ({
      status: { ...st.status, position: next },
    }));
  }, 100);
}

function stopPositionTimer() {
  if (positionTimer) {
    clearInterval(positionTimer);
    positionTimer = null;
  }
}

const initialStatus: PlayerStatus = {
  isReady: false,
  isPlaying: false,
  position: 0,
  duration: 0,
  volume: 0.8,
  currentTrack: null,
  error: null,
};

function applyState(state: PlaybackState | null) {
  const s = usePlayerStore.getState();
  if (!state) {
    stopPositionTimer();
    usePlayerStore.setState({
      status: {
        ...s.status,
        isPlaying: false,
        position: 0,
        duration: 0,
        currentTrack: null,
      },
    });
    return;
  }
  const track = state.track_window.current_track;
  const playing = !state.paused;

  // Reset the interpolation baseline on each authoritative SDK update.
  lastPosition = state.position;
  lastPositionAt = Date.now();

  if (playing) {
    startPositionTimer();
  } else {
    stopPositionTimer();
  }

  usePlayerStore.setState({
    status: {
      isReady: true,
      isPlaying: playing,
      position: state.position,
      duration: state.duration,
      volume,
      currentTrack: {
        id: track.id,
        name: track.name,
        uri: track.uri,
        artists: track.artists.map((a) => a.name),
        albumName: track.album.name,
        imageUrl: track.album.images[0]?.url ?? null,
      },
      error: null,
    },
  });
}

async function activateDevice() {
  if (activated || !deviceId) return;
  const spotifyId = useAuthStore.getState().spotifyId;
  if (!spotifyId) return;

  const maxAttempts = 5;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      await api.activatePlayer(spotifyId, deviceId);
      activated = true;
      return;
    } catch (err) {
      if (attempt === maxAttempts) {
        console.error('[player] activate device failed after retries:', err);
        return;
      }
      await new Promise((r) => setTimeout(r, attempt * 500));
    }
  }
}

function initPlayer() {
  if (!sdkReady || !token || player) return;

  const t = token;
  player = new window.Spotify.Player({
    name: 'HanSong Player',
    getOAuthToken: (cb) => cb(t),
    volume,
  });

  player.addListener('ready', async (data) => {
    const { device_id } = data as { device_id: string };
    deviceId = device_id;
    usePlayerStore.setState((s) => ({
      status: { ...s.status, isReady: true, error: null },
    }));
    try {
      volume = await player!.getVolume();
      usePlayerStore.setState((s) => ({ status: { ...s.status, volume } }));
    } catch {
      // ignore volume read failure
    }
    await activateDevice();
  });

  player.addListener('not_ready', (data) => {
    const { device_id: d } = data as { device_id: string };
    console.warn('Player not ready, device:', d);
    usePlayerStore.setState((s) => ({
      status: { ...s.status, isReady: false },
    }));
  });

  player.addListener('player_state_changed', (state) => {
    applyState(state as PlaybackState | null);
  });

  player.addListener('initialization_error', (data) => {
    const { message } = data as { message: string };
    usePlayerStore.setState((s) => ({ status: { ...s.status, error: message } }));
  });
  player.addListener('authentication_error', (data) => {
    const { message } = data as { message: string };
    usePlayerStore.setState((s) => ({ status: { ...s.status, error: message } }));
  });
  player.addListener('account_error', (data) => {
    const { message } = data as { message: string };
    usePlayerStore.setState((s) => ({ status: { ...s.status, error: message } }));
  });

  player.connect();
}

function ensureSdkLoaded() {
  if (initialized) return;
  initialized = true;

  if (window.Spotify) {
    sdkReady = true;
    initPlayer();
    return;
  }

  window.onSpotifyWebPlaybackSDKReady = () => {
    sdkReady = true;
    initPlayer();
  };

  const script = document.createElement('script');
  script.src = SDK_URL;
  script.async = true;
  document.body.appendChild(script);
}

export const usePlayerStore = create<PlayerState>((set) => ({
  status: initialStatus,

  init(accessToken: string) {
    token = accessToken;
    ensureSdkLoaded();
    initPlayer();
  },

  connect() {
    player?.connect();
  },

  togglePlay() {
    player?.togglePlay();
  },

  pause() {
    player?.pause();
  },

  resume() {
    player?.resume();
  },

  seek(positionMs: number) {
    player?.seek(positionMs);
  },

  setVolume(v: number) {
    volume = v;
    set((s) => ({ status: { ...s.status, volume: v } }));
    player?.setVolume(v);
  },

  async next() {
    const spotifyId = useAuthStore.getState().spotifyId;
    if (!spotifyId) return;
    try {
      await api.next(spotifyId);
    } catch (err) {
      console.error('[player] next failed:', err);
    }
  },

  async previous() {
    const spotifyId = useAuthStore.getState().spotifyId;
    if (!spotifyId) return;
    try {
      await api.previous(spotifyId);
    } catch (err) {
      console.error('[player] previous failed:', err);
    }
  },
}));
