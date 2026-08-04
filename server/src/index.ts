import express from 'express';
import cors from 'cors';
import { config, assertConfig } from './config.js';
import { initDb } from './db.js';
import { initRedis } from './redis.js';
import { authRouter } from './routes/auth.js';
import { songsRouter } from './routes/songs.js';

async function main() {
  assertConfig();

  await initDb();
  await initRedis();

  const app = express();

  app.use(
    cors({
      origin: config.corsOrigin,
      credentials: true,
    })
  );
  app.use(express.json());

  // Health check
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'hansong-server' });
  });

  // Routes
  app.use('/api/auth', authRouter);
  app.use('/api/songs', songsRouter);

  app.listen(config.port, () => {
    console.log(`[hansong] server listening on http://localhost:${config.port}`);
  });
}

main().catch((err) => {
  console.error('[hansong] fatal startup error:', err);
  process.exit(1);
});
