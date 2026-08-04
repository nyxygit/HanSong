import crypto from 'node:crypto';
import { config } from '../config.js';

const TOKEN_URL = 'https://accounts.spotify.com/api/token';
const API_URL = 'https://api.spotify.com/v1';

/**
 * PKCE helpers.
 * The browser generates the verifier + challenge; the server only needs the
 * verifier to exchange the authorization code for tokens.
 */
export function generateCodeChallenge(verifier: string): string {
  return crypto
    .createHash('sha256')
    .update(verifier)
    .digest('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

export function buildAuthorizeUrl(state: string, codeChallenge: string): string {
  const params = new URLSearchParams({
    client_id: config.spotify.clientId,
    response_type: 'code',
    redirect_uri: config.spotify.redirectUri,
    state,
    scope: config.spotify.scopes.join(' '),
    code_challenge_method: 'S256',
    code_challenge: codeChallenge,
  });
  return `https://accounts.spotify.com/authorize?${params.toString()}`;
}

interface TokenResponse {
  access_token: string;
  token_type: string;
  scope: string;
  expires_in: number;
  refresh_token?: string;
}

/**
 * Exchange an authorization code (plus PKCE verifier) for tokens.
 */
export async function exchangeCode(
  code: string,
  codeVerifier: string
): Promise<TokenResponse> {
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    redirect_uri: config.spotify.redirectUri,
    client_id: config.spotify.clientId,
    code_verifier: codeVerifier,
  });

  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Authorization:
        'Basic ' +
        Buffer.from(
          `${config.spotify.clientId}:${config.spotify.clientSecret}`
        ).toString('base64'),
    },
    body,
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Token exchange failed (${res.status}): ${text}`);
  }

  return (await res.json()) as TokenResponse;
}

/**
 * Refresh an expired access token using the refresh token.
 */
export async function refreshAccessToken(
  refreshToken: string
): Promise<TokenResponse> {
  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
    client_id: config.spotify.clientId,
  });

  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Authorization:
        'Basic ' +
        Buffer.from(
          `${config.spotify.clientId}:${config.spotify.clientSecret}`
        ).toString('base64'),
    },
    body,
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Token refresh failed (${res.status}): ${text}`);
  }

  return (await res.json()) as TokenResponse;
}

export interface SpotifyUser {
  id: string;
  display_name: string | null;
  email: string | null;
  product: string | null;
  images: { url: string }[];
}

/**
 * Fetch the current user's profile from the Spotify Web API.
 */
export async function fetchMe(accessToken: string): Promise<SpotifyUser> {
  const res = await fetch(`${API_URL}/me`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch Spotify profile (${res.status})`);
  }
  return (await res.json()) as SpotifyUser;
}

export interface SpotifyTrack {
  id: string;
  name: string;
  uri: string;
  duration_ms: number;
  artists: { name: string }[];
  album: { name: string; images: { url: string }[] };
}

/**
 * Fetch a single track by its Spotify ID from the Web API.
 */
export async function getTrack(
  accessToken: string,
  trackId: string
): Promise<SpotifyTrack> {
  const res = await fetch(`${API_URL}/tracks/${encodeURIComponent(trackId)}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch track (${res.status})`);
  }
  return (await res.json()) as SpotifyTrack;
}

/**
 * Skip to the next track in the user's playback queue.
 * Requires an active device; the Web Playback SDK device must be the active one.
 */
export async function nextTrack(accessToken: string): Promise<void> {
  const res = await fetch(`${API_URL}/me/player/next`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok && res.status !== 204) {
    throw new Error(`Failed to skip to next track (${res.status})`);
  }
}

/**
 * Go back to the previous track in the user's playback queue.
 */
export async function previousTrack(accessToken: string): Promise<void> {
  const res = await fetch(`${API_URL}/me/player/previous`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok && res.status !== 204) {
    throw new Error(`Failed to go to previous track (${res.status})`);
  }
}

/**
 * Transfer playback to a specific device (e.g. the Web Playback SDK device).
 * This makes the given device the active playback device so it receives
 * player_state_changed events and can be controlled.
 */
export async function transferPlayback(
  accessToken: string,
  deviceId: string
): Promise<void> {
  const res = await fetch(`${API_URL}/me/player`, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ device_ids: [deviceId], play: false }),
  });
  if (!res.ok && res.status !== 204) {
    throw new Error(`Failed to transfer playback (${res.status})`);
  }
}
