import 'dotenv/config';

/**
 * Centralized configuration loaded from environment variables.
 * All secrets live in the server (never in the browser).
 */
export const config = {
  port: Number(process.env.PORT ?? 4000),
  clientUrl: process.env.CLIENT_URL ?? 'http://127.0.0.1:5173',
  // CORS compares against the origin (scheme + host), not the full path.
  // Derive it from CLIENT_URL so it works whether CLIENT_URL includes a path
  // (e.g. https://nyxygit.github.io/HanSong) or not.
  corsOrigin:
    process.env.CORS_ORIGIN ??
    (() => {
      try {
        const u = new URL(process.env.CLIENT_URL ?? 'http://127.0.0.1:5173');
        return u.origin;
      } catch {
        return process.env.CLIENT_URL ?? 'http://127.0.0.1:5173';
      }
    })(),
  spotify: {
    clientId: process.env.SPOTIFY_CLIENT_ID ?? '',
    clientSecret: process.env.SPOTIFY_CLIENT_SECRET ?? '',
    redirectUri:
      process.env.SPOTIFY_REDIRECT_URI ?? 'http://127.0.0.1:4000/api/auth/callback',
    scopes: [
      'streaming',
      'user-read-email',
      'user-read-private',
      'user-read-playback-state',
      'user-modify-playback-state',
      'user-read-currently-playing',
    ],
  },
  database: {
    connectionString:
      process.env.DATABASE_URL ??
      'postgres://hansong:hansong@localhost:5432/hansong',
  },
  redis: {
    url: process.env.REDIS_URL ?? 'redis://localhost:6379',
  },
  session: {
    // Secret used to sign the PKCE state cookie.
    secret: process.env.SESSION_SECRET ?? 'dev-secret-change-me',
  },
};

export function assertConfig() {
  const missing: string[] = [];
  if (!config.spotify.clientId) missing.push('SPOTIFY_CLIENT_ID');
  if (!config.spotify.clientSecret) missing.push('SPOTIFY_CLIENT_SECRET');
  if (missing.length > 0) {
    throw new Error(
      `Missing required environment variables: ${missing.join(', ')}. ` +
        'Copy server/.env.example to server/.env and fill in your Spotify app credentials.'
    );
  }
}
