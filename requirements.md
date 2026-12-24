# Crcibuzz — Product and System Requirements

> Coding agent context: This document defines **what the system must do** and the conditions under which it is considered correct. Read [architecture.md](architecture.md) for technical design and implementation constraints. This is a requirements specification, not a delivery plan or a claim that features already exist.

## 1. Product context

Crcibuzz is an original, mobile-first cricket engagement web application. It provides a continuously running **simulated** cricket match, a live scoreboard, a ball-by-ball feed, free fan quizzes, a leaderboard, moderated fan chat and AI-assisted match commentary and questions.

The entire core experience must work without any external sports data feed. A backend-controlled ball simulator is the source of deliveries; the match engine is the authority on cricket rules. AI can enrich the experience but must not decide score, wickets, overs or match results.

The match is fictional and must be presented as a demo, not an actual sporting event.

### Actors

- **Fan:** can register, sign in, follow the live match, and use the authenticated fan features.
- **Admin:** has fan capabilities and can trigger match simulation through an authorized backend endpoint.
- **System:** automatically simulates deliveries, maintains authoritative match state, persists data, distributes events and runs AI-related processing.

## 2. Functional requirements

| ID | Requirement | Acceptance condition |
|---|---|---|
| AUTH-01 | Signup and login using email and password | Successful request returns a token and sanitized user; duplicate emails and invalid credentials rejected |
| AUTH-02 | Server-enforced fan/admin roles | Self-registration creates a fan; only a legitimate admin can trigger simulation |
| MATCH-01 | Match listing | Provides match identifier, status and current scoreboard data |
| MATCH-02 | Accurate score | Runs, wickets, legal deliveries, overs and run rate agree with stored deliveries |
| SIM-01 | Always-live demo | Match ID is `demo`; at least one delivery every 3 seconds during healthy operation |
| SIM-02 | Continuous lifecycle | A completed simulated match leads to a new cycle without invalidating the stable demo match ID or losing history |
| SIM-03 | Manual simulation | Admin-only trigger uses the same cricket rules and persistent write path as automatic simulation |
| EVENT-01 | Persistent ball events | Every delivery is stored once logically, with a unique increasing integer sequence per match |
| EVENT-02 | Historical query | Fetch all balls strictly after supplied sequence, in ascending order |
| RT-01 | Real-time fan-out | Broadcast each committed ball to all connected fans of the subscribed match within the agreed one-second latency envelope |
| RT-02 | Recovery | Reconnect using last applied sequence; recover every missed delivery, in order, before subsequent live updates |
| UI-01 | Mobile-first experience | Scoreboard, ball feed, match state and connection status remain understandable across mobile and desktop |
| FAN-01 | Free fan engagement | Support non-monetary fan quizzes and privacy-safe leaderboard; no stakes or rewards with financial value |
| CHAT-01 | Fan chat | Authenticated participation, persistent messages, moderation and safe presentation |
| AI-01 | Commentary | Generate descriptive commentary from committed ball facts; failure cannot affect score updates |
| AI-02 | Ask the Match | Answer questions grounded in persisted match facts; do not invent data |
| AI-03 | Moderation | Detect and handle inappropriate content before it is displayed publicly |
| OPS-01 | Health endpoint | Return the specified health response when the HTTP service is available |

## 3. Cricket and simulation rules

- Match state must be calculated by deterministic backend domain logic, not the client or LLM.
- Every delivery has an outcome, associated match/cycle/innings, sequence and timestamp.
- Track total runs, wickets, extras, legal balls, current innings and match status.
- Wide and no-ball deliveries do not increase legal-ball count. They still constitute ball events and therefore increase event sequence.
- Model batting runs, extras, dismissal type, strike rotation and wicket validity according to the selected cricket ruleset; don't treat all dismissal types identically.
- Six legal deliveries form one over. Store legal balls as an integer and derive over display from quotient and remainder.
- Example: 94 legal balls display as `15.4` overs, not 15.4 decimal overs. At 142 runs, the run rate is `142 × 6 / 94 = 9.0638...`, displayed as 9.06.
- Define behavior at zero legal deliveries without division by zero.
- Handle innings completion, successful chase, match completion and a fresh cycle.
- The demo must resume from persistent state after process restart. Do not reset the database or replay already committed deliveries as newly generated deliveries.
- Automatic and admin simulation must not corrupt state when operating concurrently.
- The exact T20 ruleset, teams, allowed exceptional scenarios, tie policy and first/next-cycle timing are proposed configuration decisions, not confirmed user requirements.

## 4. API contract (user-supplied interface)

The specified paths, required request fields and explicit response envelopes are contractual. Do not silently rename them or switch the wire protocol.

| Method / path | Input | Output / access |
|---|---|---|
| GET /api/health | None | `{"status":"ok"}` |
| POST /api/auth/signup | `{email,password,name}` | `{"token":"...","user":{...}}` |
| POST /api/auth/login | `{email,password}` | `{"token":"...","user":{...}}` |
| GET /api/matches | None | Match summaries; exact shape to confirm |
| GET /api/matches/:id/balls?since=<seq> | Exclusive integer cursor | `{"balls":[...]}` with every subsequent delivery |
| WS /ws?matchId=<id>&since=<seq> | Match identifier and exclusive cursor | JSON messages with `"type":"ball"` and increasing integer `"seq"` |
| POST /api/matches/:id/predictions | `{innings,over,bucket}`, stated categories `0-5`, `6-10`, `11+` | Authenticated free fan quiz only; response to confirm |
| GET /api/matches/:id/leaderboard | None | Free fan quiz standings; response to confirm |
| POST /api/matches/:id/chat | `{text}` | Authenticated chat submission; response to confirm |
| POST /api/matches/:id/ask | `{question}` | `{"answer":"..."}` |
| POST /api/matches/:id/simulate | Request body not specified | Admin only; response to confirm |

Authentication uses bearer tokens for protected HTTP requests. No token is required by the supplied WebSocket URL itself; whether the score-only stream is public or must authenticate is a decision to confirm. Any protected WebSocket traffic requires separately defined authentication and authorization.

### Sequence and history semantics

- `since` is exclusive: `since=102` returns events starting after 102.
- Sequences are per match, not per over, innings or connection; do not reset them when the next demo cycle starts.
- A new cycle must have a separate identifier to distinguish different simulated matches sharing `demo`.
- Ball history is durable. The supplied API promises all events after a cursor; pagination or retention that changes this behavior must be explicitly agreed before implementation.
- A match snapshot must carry the current score and the sequence to which that score corresponds so the client can safely subscribe from precisely that point.
- Invalid match identifiers and malformed cursors require explicit errors. Never silently skip an event.

## 5. Fan features and AI

### Free fan engagement

The predictions and leaderboard interfaces are for free, non-monetary fan quizzes. There must be no wagering, odds, entry fees, payments, deposits, payouts, cash prizes, real-world incentives or exchangeable rewards. Protect player privacy and avoid unsafe or misleading engagement.

### Chat

- Derive sender identity from the authenticated user rather than arbitrary client input.
- Validate text size, reject empty messages and rate-limit spam.
- Persist message status; only approved content is publicly distributed.
- If moderation fails, hold the message rather than displaying unchecked content.
- Support a safe display, reporting and blocking, and do not disclose personal information in public listings.

### AI

- Commentary uses committed facts from a specific delivery.
- Ask the Match retrieves current authoritative score and relevant stored ball history before answering.
- Return deterministic facts directly where appropriate; say when an answer cannot be established.
- Use one configured LLM provider initially through an abstraction. Possible providers include Gemini, Groq, OpenRouter and Bedrock.
- AI must never author the authoritative match state, execute admin changes or block the live ball pipeline.
- Provider failures must be handled with timeouts and safe fallbacks; credentials remain server-side.

## 6. Non-functional requirements

| Area | Requirement |
|---|---|
| Correctness | Persisted delivery, sequence and scoreboard update must agree; all fans converge to the same authoritative state |
| Real-time delivery | User target: every connected fan receives a new ball within one second; measure commit-to-client latency under a documented concurrency profile |
| Reliability | Restart and reconnect recovery; explicitly report temporary failures rather than pretending a feed is live |
| Data durability | Persist users, deliveries, match state, free quiz responses and chat across process restarts |
| Security | Server-side validation, verified credentials and role checks, secure transport, rate limits and safe error responses |
| Privacy | No passwords/hashes/tokens in public responses; minimize sensitive data in logs and public profiles |
| Accessibility | Responsive UI, readable typography, keyboard navigation, accessible labels and status feedback |
| Performance | Bound connection queues, AI requests and data processing; monitor event delay and avoid blocking score delivery |
| Observability | Measure simulator freshness, connection counts, publication failures, replay/gap recovery and AI failures |
| Maintainability | Strong TypeScript types, stable API schemas, separable modules, migrations and automated tests |

The latency target is not a claim about network outages or unbounded traffic. Numeric concurrency and infrastructure budgets have not been supplied and must be agreed for proof of performance.

## 7. Minimum acceptance scenarios

1. Signup and login succeed for valid data; duplicate email, invalid credentials and expired/invalid tokens fail.
2. A fan invoking the simulator receives an authorization failure and no state changes.
3. A valid admin invocation and the scheduled simulator both use the same domain logic.
4. Runs, wickets, overs and run rate are correct after legal/illegal deliveries and innings transitions.
5. The demo runs continuously during healthy operation and creates a new cycle after completion.
6. Stored sequences are unique and ordered even during concurrent requests.
7. Ball history returns every event after the requested integer cursor.
8. Multiple subscribers receive identical authoritative ball events.
9. Disconnect after sequence 102; reconnect retrieves every subsequent delivery in order.
10. A ball committed during historical replay is not lost, duplicated logically or delivered ahead of missed balls.
11. After application restart, users, ball history, scoreboard and chat persist.
12. Interruption to distributed event delivery does not corrupt persisted state; clients can recover.
13. Chat rejects invalid content and does not expose pending or disapproved messages.
14. Q&A is grounded in the match; LLM failure does not stop the simulator or score updates.
15. The frontend accurately reflects backend state on mobile and desktop; reconnecting and error states are visible.
16. The stated healthy-operation delivery interval and real-time latency target are verified with measured evidence.

## 8. Out of scope and decisions to confirm

Out of scope: actual cricket data providers, live video streaming, financial transactions, gambling or exact recreation of any existing proprietary application.

Confirm before treating as settled: match format and complete ruleset; exact response DTOs where unspecified; public/private access for match, leaderboard and WebSocket reads; refresh/logout behavior; chat history retrieval; user privacy and retention policy; AI provider; concurrent load target; production hosting.

For the coding agent: preserve the confirmed requirements, mark assumptions explicitly and ask for clarification when a decision changes a contractual behavior.
