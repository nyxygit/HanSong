import { Router } from 'express';
import crypto from 'node:crypto';
import { config } from '../config.js';
import { pool } from '../db.js';
import {
  buildAuthorizeUrl,
  exchangeCode,
  fetchMe,
  generateCodeChallenge,
  refreshAccessToken,
} from '../services/spotify.js';

export const authRouter = Router();

/**
 * A minimal signed-cookie helper so we can persist the PKCE verifier + state
 * across the OAuth redirect without pulling in a full session library.
 */
function sign(value: string): string {
  return crypto
    .createHmac('sha256', config.session.secret)
    .update(value)
    .digest('base64url');
}

function makeCookie(name: string, value: string, maxAgeSec: number): string {
  const payload = `${value}.${sign(value)}`;
  return `${name}=${payload}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}`;
}

function verifyCookie(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  const match = cookieHeader
    .split(';')
    .map((c) => c.trim())
    .find((c) => c.startsWith(`${name}=`));
  if (!match) return null;
  const payload = match.slice(name.length + 1);
  const dot = payload.lastIndexOf('.');
  if (dot === -1) return null;
  const value = payload.slice(0, dot);
  const sig = payload.slice(dot + 1);
  if (sign(value) !== sig) return null;
  return value;
}

/**
 * GET /api/auth/login
 * Redirects the browser to Spotify's authorize endpoint with PKCE.
 */
authRouter.get('/login', (_req, res) => {
  const state = crypto.randomBytes(16).toString('hex');
  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = generateCodeChallenge(verifier);

  const authorizeUrl = buildAuthorizeUrl(state, challenge);

  res.setHeader('Set-Cookie', [
    makeCookie('hs_state', state, 600),
    makeCookie('hs_verifier', verifier, 600),
  ]);
  res.redirect(authorizeUrl);
});

/**
 * GET /api/auth/callback
 * Spotify redirects here after the user authorizes. Exchanges the code for
 * tokens, stores the user, and redirects back to the SPA with a session token.
 */
authRouter.get('/callback', async (req, res) => {
  const { code, state, error } = req.query as {
    code?: string;
    state?: string;
    error?: string;
  };

  const cookieHeader = req.headers.cookie;
  const storedState = verifyCookie(cookieHeader, 'hs_state');
  const storedVerifier = verifyCookie(cookieHeader, 'hs_verifier');

  if (error) {
    return res.redirect(`${config.clientUrl}/?error=${encodeURIComponent(error)}`);
  }

  if (!code || !state || !storedState || state !== storedState) {
    return res.redirect(`${config.clientUrl}/?error=state_mismatch`);
  }
  if (!storedVerifier) {
    return res.redirect(`${config.clientUrl}/?error=missing_verifier`);
  }

  try {
    const tokens = await exchangeCode(code, storedVerifier);
    const profile = await fetchMe(tokens.access_token);

    const expiresAt = new Date(Date.now() + tokens.expires_in * 1000);

    await pool.query(
      `INSERT INTO users (spotify_id, display_name, email, access_token, refresh_token, token_expires_at)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (spotify_id)
       DO UPDATE SET
         display_name = EXCLUDED.display_name,
         email = EXCLUDED.email,
         access_token = EXCLUDED.access_token,
         refresh_token = COALESCE(EXCLUDED.refresh_token, users.refresh_token),
         token_expires_at = EXCLUDED.token_expires_at`,
      [
        profile.id,
        profile.display_name,
        profile.email,
        tokens.access_token,
        tokens.refresh_token ?? null,
        expiresAt,
      ]
    );

    // Clear the OAuth cookies and set a signed identity cookie, then redirect.
    // We also pass the spotify_id in the URL so the SPA can resolve the user
    // without depending on the cookie being forwarded through the dev proxy.
    res.setHeader('Set-Cookie', [
      'hs_state=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0',
      'hs_verifier=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0',
      makeCookie('hs_identity', profile.id, 60 * 60 * 24 * 30),
    ]);
    res.redirect(
      `${config.clientUrl}/?login=success&spotifyId=${encodeURIComponent(profile.id)}`
    );
  } catch (err) {
    console.error('[auth/callback] error:', err);
    res.redirect(`${config.clientUrl}/?error=token_exchange_failed`);
  }
});

/**
 * POST /api/auth/refresh
 * Refreshes an expired access token for the given spotify_id.
 * Body: { spotifyId }
 */
authRouter.post('/refresh', async (req, res) => {
  const { spotifyId } = req.body as { spotifyId?: string };
  if (!spotifyId) {
    return res.status(400).json({ error: 'spotifyId is required' });
  }

  try {
    const result = await pool.query(
      `SELECT refresh_token FROM users WHERE spotify_id = $1`,
      [spotifyId]
    );
    const user = result.rows[0];
    if (!user?.refresh_token) {
      return res.status(401).json({ error: 'No refresh token for user' });
    }

    const tokens = await refreshAccessToken(user.refresh_token);
    const expiresAt = new Date(Date.now() + tokens.expires_in * 1000);

    await pool.query(
      `UPDATE users
       SET access_token = $1,
           refresh_token = COALESCE($2, refresh_token),
           token_expires_at = $3
       WHERE spotify_id = $4`,
      [tokens.access_token, tokens.refresh_token ?? null, expiresAt, spotifyId]
    );

    res.json({
      accessToken: tokens.access_token,
      expiresIn: tokens.expires_in,
    });
  } catch (err) {
    console.error('[auth/refresh] error:', err);
    res.status(500).json({ error: 'Refresh failed' });
  }
});

/**
 * GET /api/auth/me
 * Returns the current user's profile. Expects ?spotifyId=... (the browser
 * holds the access token in memory and passes its identity here).
 */
authRouter.get('/me', async (req, res) => {
  const spotifyId = req.query.spotifyId as string | undefined;
  if (!spotifyId) {
    return res.status(400).json({ error: 'spotifyId query param required' });
  }

  try {
    const result = await pool.query(
      `SELECT id, spotify_id, display_name, email, token_expires_at
       FROM users WHERE spotify_id = $1`,
      [spotifyId]
    );
    const user = result.rows[0];
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    res.json(user);
  } catch (err) {
    console.error('[auth/me] error:', err);
    res.status(500).json({ error: 'Failed to load user' });
  }
});

/**
 * GET /api/auth/session
 * Returns the current user's identity from the signed session cookie.
 * The SPA calls this after the OAuth callback to learn its spotify_id.
 */
/**
 * GET /api/auth/token
 * Returns the current user's Spotify access token (refreshing if expired).
 * The token is held in memory on the client (never persisted to localStorage).
 * Body/query: ?spotifyId=...
 */
authRouter.get('/token', async (req, res) => {
  const spotifyId = req.query.spotifyId as string | undefined;
  if (!spotifyId) {
    return res.status(400).json({ error: 'spotifyId query param required' });
  }

  try {
    const result = await pool.query(
      `SELECT access_token, refresh_token, token_expires_at FROM users WHERE spotify_id = $1`,
      [spotifyId]
    );
    const user = result.rows[0];
    if (!user?.access_token) {
      return res.status(401).json({ error: 'No access token for user' });
    }

    // Refresh if the token is expired or about to expire (< 60s left).
    const expiresAt = new Date(user.token_expires_at);
    const isExpired = Date.now() > expiresAt.getTime() - 60_000;

    if (isExpired && user.refresh_token) {
      const tokens = await refreshAccessToken(user.refresh_token);
      const newExpiresAt = new Date(Date.now() + tokens.expires_in * 1000);
      await pool.query(
        `UPDATE users
         SET access_token = $1,
             refresh_token = COALESCE($2, refresh_token),
             token_expires_at = $3
         WHERE spotify_id = $4`,
        [tokens.access_token, tokens.refresh_token ?? null, newExpiresAt, spotifyId]
      );
      return res.json({ accessToken: tokens.access_token, expiresIn: tokens.expires_in });
    }

    res.json({ accessToken: user.access_token });
  } catch (err) {
    console.error('[auth/token] error:', err);
    res.status(500).json({ error: 'Failed to load token' });
  }
});

authRouter.get('/session', async (req, res) => {
  const spotifyId = verifyCookie(req.headers.cookie, 'hs_identity');
  if (!spotifyId) {
    return res.status(401).json({ error: 'Not authenticated' });
  }

  try {
    const result = await pool.query(
      `SELECT id, spotify_id, display_name, email, token_expires_at
       FROM users WHERE spotify_id = $1`,
      [spotifyId]
    );
    const user = result.rows[0];
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    res.json(user);
  } catch (err) {
    console.error('[auth/session] error:', err);
    res.status(500).json({ error: 'Failed to load session' });
  }
});
