# Crcibuzz — Implementation Status & Next Stages Plan

> Aligned with [requirements.md](requirements.md) and [architecture.md](architecture.md).

---

## 1. Completed Checklist

- [x] **Monorepo & Local Infrastructure** (`package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `infra/docker-compose.yml`, `.env.example`, `README.md`)
- [x] **Shared Contracts (`packages/contracts`)**: Zod schemas & TypeScript types for REST DTOs, cursor-paginated ball history, and all 11 WebSocket server frames + client `auth`/`ping` frames
- [x] **Pure Cricket Domain Engine (`packages/cricket-domain`)**: Deterministic ruleset, extras/wickets validation, integer `legalBalls` over display (`94 -> 15.4`), zero-ball-safe run rate, innings/chase transitions, pre-over prediction cutoff, bucket scoring, and **7/7 passing unit tests**
- [x] **PostgreSQL Schema & Automated Migrations (`apps/api/prisma`)**: Full relational schema + `202612240001_init` + `202612240002_seed_sample_accounts` (idempotent demo `ADMIN` and `FAN` accounts), applied to local PostgreSQL (`cricklub`)
- [x] **Auth & Refresh Tokens (`apps/api/src/modules/auth`)**: `signup` (`FAN` enforced), `login`, `refresh` (DB-backed token rotation), `logout`, `JwtAuthGuard`, `RolesGuard`
- [x] **Transactional Write Path & Outbox (`matches`, `events`)**: Single `SELECT ... FOR UPDATE` transaction for ball + score + monotonic `seq` + prediction settlement + `OutboxEvent` + pending `Commentary`, plus Redis Pub/Sub publisher with backoff & local fallback
- [x] **Simulator & Admin Trigger (`simulator`)**: 3-over automatic cycle (`2500ms` interval, PG advisory lock, restart recovery) and admin-only `POST /api/matches/:id/simulate` (configurable `oversPerInnings`)
- [x] **Native WebSocket Gateway (`realtime`)**: `/ws?matchId=<id>&since=<seq>` using `ws` with buffer-before-watermark replay, gap repair from PostgreSQL, duplicate suppression, `resync_required`, and post-connect `auth` for `chat`
- [x] **Engagement, Chat & AI Isolation (`engagement`, `chat`, `ai`)**: Pre-over free predictions, authenticated leaderboard, moderated chat (`PENDING -> APPROVED | REJECTED | HELD`) with report/block, async `CommentaryWorker`, `POST /api/matches/:id/ask`, and `HttpLlmProvider` (`gemini` / `groq` / `openrouter`) + `mock` fallback
- [x] **Mobile-First React Web Client (`apps/web`)**: Vite + Tailwind UI (`Scoreboard`, `BallFeed`, `EngagementPanel`, `ChatPanel`, `AskPanel`, `AuthModal`, `httpClient`, `wsClient`), built cleanly (`pnpm.cmd -r build`)
- [x] **Initial API & WS Integration Tests (`apps/api/test/api-ws.integration.spec.ts`)**: **3/3 passing** (`GET /api/health`, fan/admin role enforcement + refresh rotation + seeded admin simulate, and native `/ws` replay)

---

## 2. Next Stages of Implementation

### Stage 1 — Redis Infrastructure & Multi-Instance Readiness
- Start Redis 7 (`docker compose -f infra/docker-compose.yml up -d redis` or host Redis on `localhost:6379`).
- Verify `GET /api/health/ready` returns `{ status: "ready", postgres: true, redis: true }`.
- Verify Redis Pub/Sub delivery across multiple API instances and automatic recovery when Redis drops and reconnects.

### Stage 2 — Frontend End-to-End Wiring & History Pagination
- Run `pnpm.cmd dev:web` alongside `pnpm.cmd dev:api` and verify live 2.5s updates at `http://localhost:5173`.
- Wire the `"Load more deliveries"` button in `apps/web/src/App.tsx` to `httpClient.getBalls(matchId, oldestLoadedSeqOrCursor, limit)` using `hasMore` from `PaginatedBallsResponse` (currently `hasMoreHistory` is hardcoded to `false`).
- Verify mobile & desktop layouts, reconnect banner states, pre-over prediction lockouts, chat report/block, and admin simulate controls.

### Stage 3 — Full Acceptance Test Suite (`requirements.md` §7)
- **Expanded API/DB/WS integration tests** (`apps/api/test/`):
  - Concurrent automatic + admin `simulate` requests preserving unique monotonic `seq`.
  - Ball committed *during* WebSocket historical replay (no loss, duplication, or out-of-order delivery).
  - Pre-over prediction lockout, over settlement, and privacy-safe leaderboard.
  - Chat moderation (`APPROVED` / `REJECTED` / `HELD`) and user blocking.
  - AI provider timeout/failure isolation (score updates and simulator continue unaffected).
- **Playwright E2E tests** (`tests/e2e/`): Mobile and desktop user flows (signup/login, live feed, quiz, chat, ask, admin simulate, reconnect).
- **Latency & Load Benchmark** (`tests/load/`): Measure healthy-operation delivery interval (≤ 3s) and commit-to-client WS latency (≤ 1s) under concurrent subscribers.

### Stage 4 — Live LLM Provider Activation
- Configure `AI_PROVIDER` (`gemini`, `groq`, or `openrouter`), `AI_API_KEY`, and `AI_MODEL` in `.env` and `apps/api/.env`.
- Verify live AI commentary generation, grounded Ask the Match responses, and LLM chat moderation, plus timeout/fallback behavior on invalid keys or slow responses.

### Stage 5 — Observability & Production Hardening
- Add structured metrics/logging for simulator freshness, active WS connections, outbox pending age, replay gap repairs, and AI error rates.
- Ensure clean test/app teardown (`RedisService` quit on shutdown so Jest exits without open-handle warnings).
- Rotate/disable migration-seeded demo credentials and configure `HTTPS`/`WSS`, trusted `WS_ALLOWED_ORIGINS`, and `JWT_SECRET` for production hosting.
