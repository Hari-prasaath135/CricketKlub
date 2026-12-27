# Playwright E2E Tests

End-to-end tests simulating real authenticated fans across:
- Next-over bucket score poll, duplicate guard, persistence across reload, and leaderboard scope toggle (`All Matches` / `This Match`)
- Two-user real-time fan chat over WebSockets
- Floating Match Agent chatbot (live score, striker lookup, off-topic refusal)

## Prerequisites
1. API running on `http://localhost:3001` (`corepack pnpm dev:api`)
2. Web app running on `http://localhost:5173` (`corepack pnpm dev:web`)
3. Playwright browsers installed once:
   ```powershell
   npx -y @playwright/test install chromium
   ```

## Run
```powershell
npx -y @playwright/test test -c tests/e2e/playwright.config.ts
```

Optional overrides:
- `E2E_BASE_URL` (default `http://localhost:5173`)
- `E2E_API_URL` (default `http://localhost:3001`)
