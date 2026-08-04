# HanSong — Architecture & Implementation Plan

**Goal:** A browser-based web app to learn Chinese by singing along to Spotify songs, with full Spotify Premium playback control, synced karaoke lyrics (Traditional → Simplified), English translations, fill-in-the-blank vocabulary practice, and a top-priority Verse/Line Replay Loop mode.

---

## 1. High-Level System Architecture

```mermaid
flowchart TD
    subgraph Client [Browser - React SPA]
        UI[React UI]
        SDK[Spotify Web Playback SDK]
        Player[Player Controller Hook]
        Karaoke[Karaoke / Lyrics Engine]
        Replay[Replay Loop Engine]
    end

    subgraph Server [Node.js Backend - Express]
        Auth[Spotify OAuth Proxy]
        API[REST API]
        LyricsSvc[Lyrics Service]
        TransSvc[Translation Service]
        ProgressSvc[Progress Service]
    end

    subgraph Data [Data Stores]
        DB[(PostgreSQL)]
        Cache[(Redis)]
    end

    subgraph External [External Services]
        Spotify[Spotify Web API]
        LRCLIB[LRCLIB API]
        OpenCC[OpenCC - Trad to Simp]
        Translator[Translation API]
    end

    UI --> SDK
    SDK --> Spotify
    UI --> API
    Player --> SDK
    Karaoke --> LyricsSvc
    Replay --> Player
    Replay --> ProgressSvc

    API --> Auth
    API --> LyricsSvc
    API --> ProgressSvc
    LyricsSvc --> LRCLIB
    LyricsSvc --> OpenCC
    LyricsSvc --> Translator
    ProgressSvc --> DB
    ProgressSvc --> Cache
    LyricsSvc --> Cache
    Auth --> Spotify
```

### Component Responsibilities

**Frontend (React + TypeScript + Vite)**
- **Spotify Web Playback SDK** — runs in the browser, connects to the user's Spotify Premium account, provides `play()`, `pause()`, `seek()`, and real-time `position`/`duration` state. This is the ONLY way to get full playback control (play/pause/seek) in a browser.
- **Player Controller Hook** — a single `usePlayer()` hook wrapping the SDK, exposing `play`, `pause`, `seek`, `currentTrack`, `position`, `isPlaying`. All other components consume this hook so there's one source of truth for playback state.
- **Karaoke Engine** — takes synced lyric lines `[{time, text}]` and the current playback position, computes which line is active, and drives a smooth scrolling view (CSS transform based on fractional progress within a line).
- **Replay Loop Engine** — the core feature. Given a target `{startTime, endTime}`, it seeks to `startTime`, plays, and on each `positionupdate` event checks if `position >= endTime`; if so, it seeks back to `startTime` and continues. Loop stops on manual stop or when the fill-in-the-blank is answered correctly.

**Backend (Node.js + Express + TypeScript)**
- **Auth Proxy** — handles the OAuth Authorization Code flow with PKCE. Spotify's Web Playback SDK needs a token; we keep the client secret server-side and exchange codes server-side, then return an access token to the browser. (PKCE is required for the SDK.)
- **Lyrics Service** — queries LRCLIB by `trackName + artistName` (and optionally `album`/`duration` for disambiguation). Falls back to plain-text lyrics if no synced version exists.
- **Translation Service** — converts each lyric line to Simplified Chinese via OpenCC, and fetches an English translation per line (cached aggressively).
- **Progress Service** — records per-song and per-verse mastery, replay counts, and fill-in-the-blank accuracy.

**Data Stores**
- **PostgreSQL** — relational data: users, songs, verses, progress, replay stats.
- **Redis** — cache for lyrics (LRCLIB results), translations, and OpenCC conversions to avoid hammering external APIs and to keep the karaoke view snappy.

---

## 2. Database Schema

```mermaid
erDiagram
    USERS ||--o{ USER_SONGS : has
    SONGS ||--o{ USER_SONGS : tracked
    SONGS ||--o{ VERSES : contains
    USER_SONGS ||--o{ VERSE_PROGRESS : tracks
    VERSES ||--o{ VERSE_PROGRESS : measured
    VERSE_PROGRESS ||--o{ REPLAY_SESSIONS : logs

    USERS {
        uuid id PK
        string spotify_id UK
        string display_name
        string access_token
        string refresh_token
        timestamp token_expires_at
        timestamp created_at
    }

    SONGS {
        uuid id PK
        string spotify_track_id UK
        string title
        string artist
        string album
        int duration_ms
        string image_url
        jsonb synced_lyrics
        jsonb translations
        string lyrics_source
        timestamp created_at
    }

    VERSES {
        uuid id PK
        uuid song_id FK
        int verse_index
        int line_start
        int line_end
        int start_ms
        int end_ms
        jsonb vocab
    }

    USER_SONGS {
        uuid id PK
        uuid user_id FK
        uuid song_id FK
        int times_played
        timestamp last_played_at
        int overall_mastery
    }

    VERSE_PROGRESS {
        uuid id PK
        uuid user_song_id FK
        uuid verse_id FK
        int replay_count
        int correct_attempts
        int total_attempts
        int mastery_score
        timestamp last_practiced_at
    }

    REPLAY_SESSIONS {
        uuid id PK
        uuid verse_progress_id FK
        int loop_count
        int duration_sec
        boolean completed
        timestamp started_at
    }
```

### Key Design Notes
- **`synced_lyrics`** stored as `jsonb` array `[{time, text, simplified, translation}]` — precomputed once at song load, so the karaoke view never re-fetches or re-translates per play.
- **`VERSES`** are derived from lyric structure (grouping lines into 4-line blocks). `start_ms`/`end_ms` are the exact timestamps the Replay Loop needs.
- **`VERSE_PROGRESS`** is the heart of progress tracking — per user, per song, per verse. `mastery_score` is computed from `correct_attempts / total_attempts` weighted with `replay_count`.
- **`REPLAY_SESSIONS`** gives an audit log of practice behavior (how many loops, how long, whether completed).

---

## 3. Main API Endpoints

### Auth
| Method | Path | Purpose |
|--------|------|---------|
| GET | `/api/auth/login` | Redirect to Spotify authorize URL (PKCE) |
| GET | `/api/auth/callback` | Exchange code for tokens, store, return to SPA |
| POST | `/api/auth/refresh` | Refresh expired access token |
| GET | `/api/auth/me` | Return current user profile |

### Songs & Lyrics
| Method | Path | Purpose |
|--------|------|---------|
| GET | `/api/songs/:spotifyTrackId` | Get song + synced lyrics + translations (cached) |
| POST | `/api/songs/:spotifyTrackId/lyrics` | Force-refresh lyrics from LRCLIB |
| GET | `/api/songs/:spotifyTrackId/verses` | Get verse segmentation for a song |

### Progress
| Method | Path | Purpose |
|--------|------|---------|
| GET | `/api/progress/songs` | List user's songs with mastery |
| GET | `/api/progress/songs/:songId` | Per-song + per-verse progress |
| POST | `/api/progress/songs/:songId/play` | Increment times_played |
| POST | `/api/progress/verses/:verseId/replay` | Record a replay loop session |
| POST | `/api/progress/verses/:verseId/attempt` | Record a fill-in-the-blank attempt (correct/incorrect) |

### Playback (thin proxy — most logic is client-side via SDK)
| Method | Path | Purpose |
|--------|------|---------|
| GET | `/api/player/state` | Get current playback state (fallback when SDK not connected) |

---

## 4. 6-Week Sprint Roadmap

### Week 1 — Foundation & Spotify Authentication
- Scaffold monorepo: `client/` (React + Vite + TS) and `server/` (Express + TS).
- Set up PostgreSQL + Redis locally (Docker Compose).
- Implement Spotify OAuth Authorization Code flow with PKCE on the backend (`/api/auth/*`).
- Create `usePlayer()` hook wrapping the Spotify Web Playback SDK.
- Verify: user logs in, sees their profile, and can play/pause a track in the browser.

### Week 2 — Playback Control & Track Loading
- Implement full playback controls: play, pause, seek, next/prev, volume.
- Add a "Now Playing" view showing track metadata (title, artist, album art).
- Wire `positionupdate` events into a central playback state store.
- Add `/api/songs/:id` endpoint that resolves a Spotify track and stores it.
- Verify: full playback control works reliably; position updates stream in real time.

### Week 3 — Lyrics Pipeline & Karaoke View
- Implement Lyrics Service: query LRCLIB by track+artist, parse LRC format into `[{time, text}]`.
- Integrate OpenCC for Traditional → Simplified conversion.
- Build the Karaoke Engine: active-line detection + smooth scrolling synchronized view.
- Add graceful fallback to plain-text lyrics when no synced version exists.
- Verify: synced lyrics scroll in sync with playback for a real song.

### Week 4 — Translations & Verse Segmentation
- Integrate a translation API (per-line English), cached in Redis + stored in `SONGS.translations`.
- Add translation toggle (show/hide) per line.
- Implement verse segmentation: group lines into 4-line verses with computed `start_ms`/`end_ms`.
- Populate `VERSES` table and expose `/api/songs/:id/verses`.
- Verify: translations toggle works; verses are correctly segmented with timestamps.

### Week 5 — Fill-in-the-Blank Learning Mode
- Implement vocabulary extraction: pick key words per line to blank out (store in `VERSES.vocab`).
- Build the fill-in-the-blank UI: type the missing character(s), instant feedback.
- Record attempts via `/api/progress/verses/:id/attempt`.
- Add a "reveal" hint and keyboard-friendly input.
- Verify: user can type answers, get feedback, and accuracy is recorded.

### Week 6 — Verse/Line Replay Loop (TOP PRIORITY) & Polish
- Implement the Replay Loop Engine: tap a line or verse → seek to `start_ms`, play, loop at `end_ms` until stopped or answered correctly.
- Wire loop completion to stop automatically when fill-in-the-blank is correct.
- Record replay sessions via `/api/progress/verses/:id/replay`.
- Add progress dashboard (per-song and per-verse mastery).
- Final polish: error states, loading skeletons, responsive layout, edge-case handling.

---

## 5. Edge Cases & Practical Solutions

| Edge Case | Practical Solution |
|-----------|--------------------|
| **Song has no lyrics on LRCLIB** | Fall back to plain-text lyrics (no timestamps) with a "no synced lyrics" notice; disable replay loop for that song; allow manual lyric entry later. |
| **LRCLIB returns wrong song (wrong version/album)** | Disambiguate by `duration_ms` (match within a tolerance) and by album; let user pick from multiple candidates if ambiguous. |
| **Playback sync drifts (position vs lyrics)** | Use the SDK's `position` as the single source of truth; add a manual "sync offset" adjustment (±ms) persisted per song; re-sync on each `player_state_changed`. |
| **Network drops mid-playback** | SDK auto-reconnects; on `player_state_changed` with no device, show a reconnect overlay; cache lyrics/translations in Redis so the karaoke view survives; queue progress writes and retry. |
| **Access token expires mid-session** | Backend auto-refresh via refresh token; frontend intercepts 401 and re-fetches token; SDK re-initialized with new token. |
| **No active Spotify device / SDK not ready** | Show a "Connect Spotify" prompt; retry SDK init; fall back to Web API playback (requires an active device) if SDK fails. |
| **Song is not Premium-eligible** | Detect non-Premium account at login; show clear messaging; SDK requires Premium. |
| **Verse has no clear 4-line grouping (chorus repeats, instrumental)** | Segment by lyric structure heuristics (blank lines, repeated blocks); allow manual verse boundary editing; instrumental gaps excluded from replay. |
| **Fill-in-the-blank has multiple valid answers** | Accept a set of valid answers per blank; case/whitespace-insensitive matching; allow "reveal" fallback. |
| **Translation API rate limits / cost** | Cache translations in Redis + DB permanently; batch translate on first load; queue background translation for uncached songs. |
| **Very long songs / many verses** | Lazy-load lyrics and translations; paginate progress; keep karaoke DOM minimal (virtualize lines). |
| **User switches songs mid-loop** | Replay Loop Engine listens to track-change events and resets/clears the loop automatically. |

---

## 6. Technology Choices (Brief Rationale)

- **Frontend: React + TypeScript + Vite** — mature ecosystem, strong typing for the complex player/lyrics state, fast HMR for rapid iteration.
- **Backend: Node.js + Express + TypeScript** — same language as frontend (one mental model), excellent Spotify SDK support, easy async handling for external API calls.
- **Database: PostgreSQL** — robust relational model for the progress/schema relationships; `jsonb` fits the flexible lyric/translation payloads.
- **Cache: Redis** — fast caching of LRCLIB responses and translations; also usable for rate limiting and session state.
- **Spotify Integration: Web Playback SDK (browser) + Web API (backend proxy)** — SDK is the only browser-native way to get full play/pause/seek on Premium; backend proxies OAuth and token refresh.
- **Lyrics: LRCLIB** — free, open, synced (LRC) lyrics API; no API key required.
- **Trad→Simplified: OpenCC** — the standard, accurate conversion library (JS port `opencc-js`), runs client or server side.
- **Translations: configurable provider** (e.g., Google Translate / DeepL / LibreTranslate) behind an interface so it can be swapped; cached in Redis + DB.
- **State: Zustand** — lightweight global store for playback + lyrics state, avoids Redux boilerplate.
- **Styling: Tailwind CSS** — fast utility-based styling for the karaoke/UI polish.

---

## 7. Developer-Ready Implementation Notes

### Replay Loop Engine (core algorithm)
```
onTapLine(line)  ->  startReplay(line.start_ms, line.end_ms)
onTapVerse(verse) -> startReplay(verse.start_ms, verse.end_ms)

startReplay(start, end):
  loopActive = true
  player.seek(start)
  player.play()
  onPositionUpdate(pos):
    if loopActive and pos >= end:
      player.seek(start)   // loop back
  onStop() or onAnswerCorrect():
    loopActive = false
    player.pause()
    recordReplaySession()
```

### Karaoke Sync
- Track `position` from SDK `player_state_changed` (fires ~every 250ms).
- Active line = last line where `line.time <= position`.
- Scroll container uses `transform: translateY` computed from fractional progress `(position - line.time) / (nextLine.time - line.time)` for smooth continuous motion.

### Token Flow
- Frontend initiates PKCE, backend exchanges code → returns `access_token` + `refresh_token`.
- Backend stores tokens in `USERS` table; frontend keeps access token in memory (not localStorage for security).
- On 401 or SDK error, call `/api/auth/refresh`.

---

## 8. Suggested Build Order (Dependencies)

1. Auth + SDK playback (Weeks 1–2) — everything depends on playback working.
2. Lyrics pipeline (Week 3) — karaoke needs synced data.
3. Translations + verses (Week 4) — replay needs verse timestamps.
4. Fill-in-the-blank (Week 5) — needs vocab + verses.
5. Replay Loop (Week 6) — needs verses + playback + fill-in-the-blank to complete the loop-on-correct behavior.
