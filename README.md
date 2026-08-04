# HanSong 🎤

Learn Chinese by singing along to your favorite Spotify songs.

A browser-based web app with full Spotify Premium playback control, synced karaoke lyrics (Traditional → Simplified), English translations, fill-in-the-blank vocabulary practice, and a Verse/Line Replay Loop for repetitive listening practice.

> **Status:** Week 1 scaffold — Spotify OAuth (PKCE) + Web Playback SDK integration.

---

## Tech Stack

- **Frontend:** React + TypeScript + Vite, Zustand (state)
- **Backend:** Node.js + Express + TypeScript
- **Database:** PostgreSQL
- **Cache:** Redis
- **Playback:** Spotify Web Playback SDK (browser) + Web API (backend proxy)
- **Lyrics:** LRCLIB (planned, Week 3)

## Project Structure

```
hansong/
├── client/          # React SPA (Vite)
│   └── src/
│       ├── components/   # LoginPage, Player
│       ├── hooks/        # usePlayer (Spotify SDK wrapper)
│       ├── store/        # authStore (Zustand)
│       └── api.ts        # API client
├── server/          # Express backend
│   └── src/
│       ├── routes/       # auth routes
│       ├── services/     # spotify service (PKCE, tokens)
│       ├── config.ts     # env config
│       ├── db.ts         # PostgreSQL pool
│       └── redis.ts      # Redis client
├── docker-compose.yml    # PostgreSQL + Redis
└── plans/                # Architecture & roadmap docs
```

## Prerequisites

- Node.js >= 20
- Docker (for PostgreSQL + Redis)
- A [Spotify Developer](https://developer.spotify.com/dashboard) app with:
  - **Redirect URI:** `http://localhost:4000/api/auth/callback`
  - **Web Playback SDK** enabled (Spotify Premium required)

## Setup

1. **Install dependencies**

   ```bash
   npm install
   ```

2. **Start PostgreSQL + Redis**

   ```bash
   docker compose up -d
   ```

3. **Configure the server**

   ```bash
   cp server/.env.example server/.env
   # Edit server/.env and set SPOTIFY_CLIENT_ID, SPOTIFY_CLIENT_SECRET, SESSION_SECRET
   ```

4. **Run the dev servers** (client + server together)

   ```bash
   npm run dev
   ```

   - Client: http://localhost:5173
   - Server: http://localhost:4000

## Scripts

| Command | Description |
|---------|-------------|
| `npm run dev` | Run client + server in watch mode |
| `npm run build` | Build both client and server |
| `npm run typecheck -w server` | Type-check the server |
| `npm run typecheck -w client` | Type-check the client |

## Deployment (Option A — full app on the web)

The app needs a backend (Express + PostgreSQL + Redis) to work — GitHub Pages alone
can't run it. This setup deploys the **backend to Render** and the **client to
GitHub Pages**.

### 1. Deploy the backend to Render

1. Push this repo to GitHub (already done).
2. Go to [render.com](https://render.com) → **New** → **Blueprint** and select the
   `HanSong` repo. Render reads `render.yaml` and provisions the API service,
   PostgreSQL, and Redis automatically.
3. In the Render dashboard, set these env vars on the `hansong-api` service:
   - `SPOTIFY_CLIENT_ID` — from your Spotify Developer app
   - `SPOTIFY_CLIENT_SECRET` — from your Spotify Developer app
   - `SPOTIFY_REDIRECT_URI` — `https://<your-api>.onrender.com/api/auth/callback`
   - `CLIENT_URL` — `https://<your-username>.github.io/HanSong`
   - `SESSION_SECRET` — a long random string (auto-generated if left blank)
4. Note your API URL (e.g. `https://hansong-api.onrender.com`).

### 2. Register the redirect URI with Spotify

In the [Spotify Developer Dashboard](https://developer.spotify.com/dashboard), add
`https://<your-api>.onrender.com/api/auth/callback` to your app's Redirect URIs and
make sure **Web Playback SDK** is enabled.

### 3. Deploy the client to GitHub Pages

1. In your GitHub repo: **Settings → Pages → Source: GitHub Actions**.
2. Add a repository secret `VITE_API_URL` = `https://<your-api>.onrender.com`
   (the backend URL from step 1).
3. Push to `main` (or run the workflow manually). The
   [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) workflow builds the
   client and deploys it to GitHub Pages.
4. Your app will be live at `https://<your-username>.github.io/HanSong`.

> Note: The Spotify Web Playback SDK requires a **Premium** account and a secure
> (HTTPS) context, which GitHub Pages provides.

## Roadmap

See [`plans/hansong-architecture-plan.md`](plans/hansong-architecture-plan.md) for the full 6-week roadmap and architecture.

- **Week 1 (current):** Foundation, Spotify OAuth (PKCE), Web Playback SDK
- **Week 2:** Full playback controls + track loading
- **Week 3:** Lyrics pipeline (LRCLIB + OpenCC) + karaoke view
- **Week 4:** Translations + verse segmentation
- **Week 5:** Fill-in-the-blank learning mode
- **Week 6:** Verse/Line Replay Loop (top priority) + polish
