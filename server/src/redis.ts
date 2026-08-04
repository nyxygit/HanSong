import { createClient } from 'redis';
import { config } from './config.js';

/**
 * Redis client for caching (lyrics, translations) and ephemeral state.
 * Lazily connected; safe to call even if Redis is temporarily down.
 */
export const redis = createClient({ url: config.redis.url });

redis.on('error', (err) => {
  console.error('[redis] error:', err.message);
});

export async function initRedis() {
  try {
    await redis.connect();
    console.log('[redis] connected');
  } catch (err) {
    console.warn('[redis] connection failed (continuing without cache):', err);
  }
}
