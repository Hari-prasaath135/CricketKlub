# Crcibuzz — Simulated Live Cricket Engagement App

Mobile-first, real-time simulated cricket engagement web application built with a modular-monolith NestJS backend, native WebSocket gateway, PostgreSQL 16 + Prisma, Redis 7 Pub/Sub, and React + TypeScript + Tailwind CSS.

> **Demo Notice:** All matches are fictional, backend-simulated demos. Seeded accounts in `202612240002_seed_sample_accounts` are for local development/demo use only — rotate or remove before production.

## Quick Start

1. **Copy environment variables:**
   ```bash
   cp .env.example .env
   ```
2. **Start PostgreSQL 16 and Redis 7:**
   ```bash
   docker compose -f infra/docker-compose.yml up -d
   ```
3. **Install dependencies and generate Prisma client:**
   ```bash
   pnpm install
   pnpm --filter @crcibuzz/api prisma:generate
   ```
4. **Apply Prisma migrations (automatically seeds demo accounts):**
   ```bash
   pnpm db:migrate
   ```
   Seeded demo accounts:
   - Admin: `admin@crcibuzz.demo` / `AdminDemo123!`
   - Fan 1: `fan1@crcibuzz.demo` / `FanDemo123!`
   - Fan 2: `fan2@crcibuzz.demo` / `FanDemo123!`
5. **Run backend & frontend:**
   ```bash
   pnpm dev:api
   pnpm dev:web
   ```
6. **Run tests:**
   ```bash
   pnpm test
   ```

## LLM Configuration

Set `AI_PROVIDER` (`mock` | `gemini` | `groq` | `openrouter`), `AI_API_KEY`, and optionally `AI_MODEL` in `.env`. When `AI_PROVIDER=mock` or no key is set, deterministic fallback commentary, moderation, and match Q&A are used without blocking live match updates.
