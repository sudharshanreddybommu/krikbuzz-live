# Krikbuzz Live — Live Cricket Match Centre with AI

A full-stack monorepo featuring a real-time cricket match centre with a background ball simulator, native WebSocket (`ws`) broadcasting with exact-order reconnect replay, over predictions with live leaderboard scoring, rate-limited & AI-moderated fan chat, and grounded Gemini Q&A / commentary.

---

## Architecture Overview

```text
krikbuzz-live/
├── backend/
│   ├── src/
│   │   ├── config.js               # Env loading & validation
│   │   ├── app.js                  # Express 5 API + WS + Simulator factory
│   │   ├── index.js                # HTTP server entrypoint
│   │   ├── db/
│   │   │   ├── schema.sql          # PostgreSQL schema (users, matches, balls, predictions, chat)
│   │   │   ├── pgStore.js          # PostgreSQL store via `pg`
│   │   │   ├── memoryStore.js      # Zero-setup in-memory fallback when DATABASE_URL is blank
│   │   │   └── index.js            # Store selector
│   │   ├── engine/
│   │   │   ├── matchData.js        # Seeded match metadata (demo: IND vs AUS, eng-sa-live)
│   │   │   └── cricketEngine.js    # Pure scoring engine (overs, extras, W, CRR/RRR, cycle loop)
│   │   ├── middleware/
│   │   │   ├── auth.js             # Bearer JWT auth & role-based guards (`user`, `admin`)
│   │   │   └── rateLimit.js        # Sliding-window rate limiter
│   │   ├── services/
│   │   │   ├── aiService.js        # @google/genai grounded Q&A, commentary & chat moderation
│   │   │   └── simulator.js        # Serialized background ball simulator (auto-starts "demo")
│   │   └── ws/
│   │       └── hub.js              # Native `ws` hub with race-free `lastSeq` reconnect replay
│   └── test/
│       ├── engine.test.js          # Unit tests for scoring, extras, cycle loop, AI guardrails
│       └── api.test.js             # API contract & WebSocket replay integration tests
├── frontend/
│   ├── src/
│   │   ├── lib/api.js              # REST API helper
│   │   ├── lib/formatters.js       # Badge & status styling helpers
│   │   ├── hooks/useMatchSocket.js # Reconnecting native WebSocket hook tracking `lastSeq`
│   │   ├── components/             # Scoreboard, BallFeed, Predictions, Leaderboard, Chat, AskAI, Admin, AuthModal
│   │   └── App.jsx                 # Mobile-first tabbed / desktop 12-col stadium dashboard
│   └── vite.config.js              # Dev proxy for /api and /ws
├── .env.example
├── docker-compose.yml              # Optional PostgreSQL 16 service
└── package.json                    # Monorepo scripts
```

---

## Quick Start

### 1. Install Dependencies
```bash
npm run install:all
```

### 2. Configure Environment (Optional for Local Demo)
Copy `.env.example` to `backend/.env` and customize as needed:
- **`DATABASE_URL`**: PostgreSQL connection string (e.g. `postgres://krikbuzz:krikbuzz@localhost:5432/krikbuzz_live`). If left blank, the backend automatically runs with an in-memory store so you can demo & test immediately.
- **`GEMINI_API_KEY`**: Google Gemini API key for `@google/genai`. Supports `gemini-2.5-flash` (default) or `gemini-3.5-flash-lite` via `GEMINI_MODEL`. If unset, the backend uses a strict, deterministic grounded fallback responder that only reads from the live match JSON.

To spin up PostgreSQL 16 quickly with Docker:
```bash
docker compose up -d
```

### 3. Run Backend & Frontend
In two terminals:
```bash
# Terminal 1 — Backend API + WS + Auto-Simulator (http://localhost:4000)
npm run dev:backend

# Terminal 2 — React + Vite Frontend (http://localhost:5173)
npm run dev:frontend
```

### 4. Demo Accounts (Seeded Automatically)
| Role  | Email | Password |
|-------|-------|----------|
| Fan (`user`) | `fan@krikbuzz.live` | `fan123` |
| Match Admin (`admin`) | `admin@krikbuzz.live` | `admin123` |

---

## Mandatory API Contract

| Method & Path | Auth | Payload | Response |
|---|---|---|---|
| `GET /api/health` | Public | — | `{ "status": "ok" }` |
| `POST /api/auth/signup` | Public | `{ email, password, name }` | `{ token, user }` |
| `POST /api/auth/login` | Public | `{ email, password }` | `{ token, user }` |
| `GET /api/matches` | Public | — | `{ matches: [...] }` |
| `GET /api/matches/:id` | Public | — | Full match state, scorecard, recent `balls`, `currentSeq` |
| `POST /api/matches/:id/predictions` | Bearer (`user`/`admin`) | `{ innings, over, bucket }` (`"0-5"`, `"6-10"`, `"11+"`) | `{ prediction }` (`409` if locked or duplicate) |
| `GET /api/matches/:id/leaderboard` | Public | — | `{ matchId, leaderboard: [...] }` |
| `POST /api/matches/:id/chat` | Bearer (`user`/`admin`) | `{ text }` | `{ message }` (`422` if moderated, `429` if rate-limited) |
| `POST /api/matches/:id/ask` | Public | `{ question }` | `{ answer, grounded, source, model }` |
| `POST /api/matches/:id/simulate` | Bearer (`admin` only) | `{ action?: "step"\|"start"\|"stop"\|"reset", count?: 1..12 }` | Generated balls & updated scorecard |

Companion helper endpoints used by the UI: `GET /api/auth/me`, `GET /api/matches/:id/predictions`, `GET /api/matches/:id/chat`, `GET /api/matches/:id/balls?afterSeq=0`.

---

## WebSocket Protocol & Reconnect Replay

- **Endpoint**: `ws://localhost:4000/ws`
- **Subscribe via query params**: `ws://localhost:4000/ws?matchId=demo&lastSeq=12`
- **Subscribe via message**:
  ```json
  { "type": "subscribe", "matchId": "demo", "lastSeq": 12 }
  ```
- **Guaranteed Ordering**: While fetching missed deliveries (`seq > lastSeq`) from storage, any live ball broadcast for that match is queued in memory for that client. All missed balls are flushed in strictly ascending `seq` order (`replay: true`) before the buffered live queue is drained (`seq > lastSentSeq`, deduplicated) and direct live streaming resumes.
- **Event types**: `subscribed`, `replay_start`, `ball`, `replay_complete`, `over_complete`, `chat`, `commentary_update`, `cycle_reset`.

---

## Testing & Build

```bash
# Run unit + API contract + WebSocket reconnect replay tests
npm test

# Build frontend for production
npm run build
```
