# Grafana k6 Load & Efficiency Tests

Simulates concurrent fans across fan chat, next-over bucket score polls, leaderboard reads (`all` & `match` scopes), and Match Agent Q&A to measure latency (`p50`/`p95`/`p99`), conflict handling (`400`/`409`), and error rates.

## Prerequisites
1. API running on `http://localhost:3001` (`corepack pnpm dev:api`)
2. Install [Grafana k6](https://grafana.com/docs/k6/latest/set-up/install-k6/) (`winget install k6 --source winget`)

## Run with Built-in Grafana k6 Live Web Dashboard
```powershell
$env:K6_WEB_DASHBOARD="true"
$env:K6_WEB_DASHBOARD_EXPORT="tests/load/reports/full-match-report.html"
$env:PROFILE="smoke"
k6 run tests/load/full-match-efficiency.js
```

For full load (ramping up to 50 concurrent VUs):
```powershell
$env:PROFILE="full"
k6 run --summary-export=tests/load/reports/full-match-summary.json tests/load/full-match-efficiency.js
```

For targeted prediction/leaderboard burst testing:
```powershell
$env:BURST_VUS="25"
$env:BURST_DURATION="30s"
k6 run tests/load/chat-and-poll-burst.js
```

## Target Efficiency Thresholds
- Unexpected error rate: `< 2%` (`< 1%` on burst)
- `GET /leaderboard`: `p95 < 200ms`, `p99 < 400ms`
- `POST /chat` & `POST /predictions`: `p95 < 300ms`
- Fast-path `POST /ask`: `p95 < 250ms`
