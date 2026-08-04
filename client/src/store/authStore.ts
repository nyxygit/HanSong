import { create } from 'zustand';
import { api, type UserProfile } from '../api';

/**
 * Auth store.
 * The Spotify access token is kept in memory (never localStorage) for security.
 * The user's spotify_id is persisted so we can restore their identity on reload.
 */
interface AuthState {
  spotifyId: string | null;
  profile: UserProfile | null;
  accessToken: string | null;
  status: 'idle' | 'loading' | 'authenticated' | 'error';
  error: string | null;
  init: () => Promise<void>;
  loadProfile: (spotifyId: string) => Promise<void>;
  setAccessToken: (token: string) => void;
  logout: () => void;
}

const STORAGE_KEY = 'hansong_spotify_id';

export const useAuthStore = create<AuthState>((set) => ({
  spotifyId: null,
  profile: null,
  accessToken: null,
  status: 'idle',
  error: null,

  async init() {
    // First try the persisted spotify_id, then fall back to the session cookie.
    const storedId = localStorage.getItem(STORAGE_KEY);
    if (storedId) {
      set({ status: 'loading', spotifyId: storedId });
      try {
        const [profile, token] = await Promise.all([
          api.getMe(storedId),
          api.getToken(storedId),
        ]);
        set({ profile, accessToken: token.accessToken, status: 'authenticated' });
        return;
      } catch {
        // Fall through to session resolution below.
      }
    }

    set({ status: 'loading' });
    try {
      const profile = await api.getSession();
      localStorage.setItem(STORAGE_KEY, profile.spotify_id);
      const token = await api.getToken(profile.spotify_id);
      set({
        spotifyId: profile.spotify_id,
        profile,
        accessToken: token.accessToken,
        status: 'authenticated',
      });
    } catch {
      localStorage.removeItem(STORAGE_KEY);
      set({ status: 'idle', spotifyId: null, profile: null, accessToken: null });
    }
  },

  async loadProfile(spotifyId: string) {
    set({ status: 'loading', spotifyId });
    try {
      const [profile, token] = await Promise.all([
        api.getMe(spotifyId),
        api.getToken(spotifyId),
      ]);
      localStorage.setItem(STORAGE_KEY, spotifyId);
      set({ profile, accessToken: token.accessToken, status: 'authenticated' });
    } catch {
      localStorage.removeItem(STORAGE_KEY);
      set({ status: 'idle', spotifyId: null, profile: null, accessToken: null });
    }
  },

  setAccessToken(token: string) {
    set({ accessToken: token });
  },

  logout() {
    localStorage.removeItem(STORAGE_KEY);
    set({
      spotifyId: null,
      profile: null,
      accessToken: null,
      status: 'idle',
      error: null,
    });
  },
}));

/** Call after a successful OAuth callback to persist identity. */
export function persistSpotifyId(spotifyId: string) {
  localStorage.setItem(STORAGE_KEY, spotifyId);
  useAuthStore.setState({ spotifyId });
}

export function getSpotifyId(): string | null {
  return useAuthStore.getState().spotifyId;
}
