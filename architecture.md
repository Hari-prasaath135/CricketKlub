# Crcibuzz — Technical Architecture

> Coding agent context: This document defines **how the system is organized and how data moves**. Read [requirements.md](requirements.md) for product requirements and the API contract. It is a proposed architecture, not a phase-by-phase plan or description of an inspected codebase.

## 1. Architectural direction

Use a **modular monolith with event-driven communication** and a clear boundary between the real-time match engine, fan-facing interactions and AI processing. A single deployable backend may host multiple modules initially. Workers and WebSocket gateways may later run as separate processes/replicas using the same contracts.

Design priorities, in order:

1. Correct match state and durable, ordered delivery history.
2. Reliable WebSocket recovery and real-time delivery to all spectators.
3. Server-side security and data consistency.
4. Mobile-first fan experience.
5. AI enrichment isolated from the critical ball processing path.

Avoid premature microservices, duplicate scoring logic or infrastructure complexity without evidence of a scaling need.

## 2. Technology choices

These choices follow the earlier design discussion and are proposed defaults, not verified repository dependencies. Adapt to an existing project without unnecessarily replacing its tools.

| Layer | Technology | Responsibility |
|---|---|---|
| Web client | React + TypeScript + Vite | Mobile-first responsive UI |
| UI styling | Tailwind CSS or existing design system | Original visual design |
| HTTP API | NestJS + TypeScript | REST controllers and business services |
| WebSocket | Native WebSocket (ws or NestJS ws adapter) | Persistent browser/server transport and JSON frames |
| DB / ORM | PostgreSQL 16 + Prisma | Durable state, constraints and transactions |
| Distributed messaging | Redis Pub/Sub | Event distribution across backend replicas |
| Reliable publishing | Transactional outbox in PostgreSQL | Retry committed but unpublished events |
| Authentication | Signed JWT bearer tokens | Verified identity and access controls |
| AI | Provider abstraction, one configurable LLM | Commentary, grounded Q&A, moderation |
| Testing | Jest, real dependency integration tests, Playwright | Domain, API, WS and user-flow verification |
| Local infrastructure | Docker Compose or existing local PostgreSQL 16 and Redis | Repeatable development environment |

**Protocol distinction:** Native WebSocket establishes client-server connections; Redis Pub/Sub distributes messages between backend instances. A Socket.IO client uses a different protocol and must not replace the specified raw `/ws?matchId=...&since=...` JSON contract without approval.

## 3. System context and data flow

```mermaid
flowchart TD
    WEB[Mobile-first React client]
    API[NestJS REST API]
    WS[Native WebSocket gateway]
    SIM[Automatic simulator]
    ADMIN[Admin trigger]
    ENG[Match engine and write service]
    AUTH[Auth and users]
    QUERY[Match queries and history]
    FAN[Fan engagement and chat]
    ASK[Grounded question service]
    PG[(PostgreSQL)]
    OUT[Transactional outbox publisher]
    REDIS[(Redis Pub/Sub)]
    COMMENT[Async commentary job worker]
    MOD[Moderation service]
    LLM[Configured LLM provider]

    WEB -->|HTTPS requests| API
    WEB <-->|WSS JSON frames| WS
    API --> AUTH
    API --> QUERY
    API --> FAN
    API --> ASK
    API --> ADMIN
    SIM --> ENG
    ADMIN --> ENG
    ENG -->|One transaction| PG
    AUTH --> PG
    QUERY --> PG
    FAN --> PG
    FAN --> MOD
    MOD --> LLM
    ASK --> PG
    ASK --> LLM
    PG --> OUT
    OUT --> REDIS
    REDIS --> WS
    PG -->|Durable replay and reconciliation| WS
    PG -->|Durable async work| COMMENT
    COMMENT --> LLM
    COMMENT --> PG
```

PostgreSQL is the source of truth. Redis messages are notifications, not authoritative historical records. WebSocket connections are transport, not persistent storage. The LLM has no authority to mutate the game.

## 4. Logical backend modules

| Module | Responsibility | Constraint |
|---|---|---|
| Auth / Users | Signup, login, identity, permission checks | Self-registration cannot grant admin role |
| Matches | Match summary, current state, ball history, cycle lifecycle | Consistent read of score plus sequence |
| Match Engine | Deterministic domain functions for cricket rules | Pure logic, no AI or transport dependency |
| Simulation | Continuous clock-based delivery generation and admin trigger coordination | One logical write stream per match |
| Persistence | Prisma repositories, transactional writes, migrations | Enforce DB constraints; no alternate write path |
| Events / Outbox | Durable publication, retries, notification routing | Publish only committed data; idempotent consumers |
| Realtime Gateway | Match subscription, connection, replay, heartbeat, backpressure | No scoring decisions; do not depend on Redis for replay |
| Fan Engagement | Free fan quizzes and standings | No financial or wagering mechanisms |
| Chat / Moderation | Validation, pending/approved state, safe broadcast | Prevent unchecked public display |
| AI | Provider interface, commentary and Q&A | No authoritative mutations or blocking the ball path |
| Configuration / Platform | Typed env, health, errors, logs and metrics | Fail clearly on required invalid configuration |

Thin controllers and gateways translate transport input into application requests. Services orchestrate use cases; a pure domain engine computes match transitions; repositories own durable DB access. Domain modules should not depend on React, Redis or provider SDKs. Share types across frontend/backend where appropriate, without bundling backend secrets or server modules into the browser.

## 5. Frontend architecture

- Responsive web shell with match view, authentication, live scoreboard, ball feed, free fan quiz and standings, fan chat and Ask the Match.
- Separate HTTP client from native WS client. Use a shared typed schema for ball events.
- Initially request an authoritative snapshot containing scoreboard and its latest committed sequence. Open WebSocket with that sequence.
- Maintain current match/cycle identity, last applied sequence, scoreboard projection, recent deliveries and connection status in client state.
- Validate received event shape. Ignore already-applied duplicate sequences; hold unexpected future sequences and recover gaps before applying later events.
- Use the server's post-delivery authoritative score projection to avoid diverging client math.
- Clearly indicate fictional demo, disconnected/reconnecting status and AI-generated content.
- Render long ball history efficiently and retain keyboard/screen-reader usability.
- Do not treat a hidden admin button as permission enforcement.

## 6. Domain model and persistence

Proposed logical schema; use migrations, proper foreign keys, database constraints and query-oriented indexing.

| Entity | Principal fields | Invariants |
|---|---|---|
| User | id, normalizedEmail, passwordHash, name, role, createdAt | unique normalized email; no public password hash |
| Match | id, currentCycleId, latestSeq, status, score projection, updatedAt | stable demo ID; monotonic latestSeq |
| MatchCycle | id, matchId, cycleNumber, teams, ruleset, status, startedAt, endedAt | unique match/cycle number |
| Innings | cycleId, number, battingTeam, bowlingTeam, runs, wickets, legalBalls, status | score and innings state consistent with ball history |
| BallEvent | matchId, cycleId, innings, seq, delivery details, postBallState, occurredAt | unique (matchId, seq), immutable committed facts |
| OutboxEvent | id, eventType, matchId, sequence, payload, attempts, nextAttemptAt, publishedAt | unique publication identity; retryable committed work |
| QuizResponse | id, userId, cycleId, quiz content/response, createdAt | free participation only; no wagering or financial fields |
| ChatMessage | id, userId, matchId, text, moderationStatus, createdAt | pending/rejected messages not publicly broadcast |
| Commentary | id, ballEventId, text, generationStatus, providerMetadata | generation keyed to source ball event |

Use an integer legal-ball count and derive over notation. Represent cricket outcomes explicitly rather than a single ambiguous value. Keep timestamp values consistently in UTC; never use timestamps as a substitute for the ball sequence.

The unique index on `(matchId, seq)` supports ordered history queries and rejects duplicate sequences. Store current score as a projection atomically with ball history so snapshots can be retrieved efficiently. History can be used to verify or reconstruct state.

For JSON, ensure sequence values remain safely representable as integer numbers within the documented API range, even if the database uses a wider integer type.

## 7. Critical event write path

All automatic and manual delivery commands converge on one application service.

```mermaid
sequenceDiagram
    participant S as Simulator/admin request
    participant E as Match write service
    participant D as PostgreSQL
    participant P as Outbox publisher
    participant R as Redis
    participant G as WS gateway
    participant F as Fans
    S->>E: Generate delivery
    E->>D: Begin transaction and lock match state
    E->>E: Validate outcome and calculate next score
    E->>D: Update sequence, insert ball, update score, insert outbox
    E->>D: Commit
    P->>D: Claim committed pending event
    P->>R: Publish event
    R-->>G: Match notification
    G-->>F: Ordered JSON ball message
    P->>D: Mark publication attempt successful
```

Transaction guarantees:

- Acquire appropriate row-level coordination or use an equivalent serialized transaction strategy.
- Read canonical current state and calculate the new valid outcome against that state.
- Allocate the next sequence as part of the same atomic write.
- Store the ball, score projection and outbox record in the transaction.
- Commit before exposing the ball to the public stream.
- On failure, roll back together. Do not broadcast a phantom delivery or consume a sequence through a nontransactional counter.

When completion occurs, transition to the next match cycle using controlled, transactional lifecycle logic. Retain historical balls and do not reuse their sequence numbers. For a newly begun cycle, ensure snapshots and transition notifications clearly identify the current cycle; do not misrepresent the previous cycle's score.

### Example proposed ball payload

```json
{
  "type": "ball",
  "matchId": "demo",
  "cycleId": "cycle-001",
  "seq": 105,
  "innings": 1,
  "legalBalls": 94,
  "over": "15.4",
  "delivery": {
    "batterRuns": 6,
    "extraRuns": 0,
    "isLegal": true,
    "wicket": false
  },
  "score": {
    "runs": 142,
    "wickets": 3,
    "runRate": 9.06
  },
  "occurredAt": "2026-01-01T00:00:00.000Z"
}
```

The values are illustrative. The required wire fields are `type: "ball"` and increasing integer `seq`; remaining fields are proposed contract details. Final schema must cover the selected cricket ruleset and be shared by API, gateway and frontend.

## 8. Always-live simulator

- Run a background timer/worker that generates at least one delivery every 3 seconds during healthy operation.
- Keep synthetic outcome generation independent of authoritative scoring. The engine validates all outcomes.
- Inject clock and random generator interfaces for deterministic tests.
- Prevent overlapping timer ticks from starting conflicting updates.
- When scaling to multiple backend instances, use a designated simulator worker or durable coordination so replicas do not each run independent schedules against the same match.
- Automatic and admin triggers share the match write service and concurrency controls.
- Resume from the saved current state after restart, ensure `demo` exists without destructive seeding, and handle new cycles idempotently.
- Expose last delivery time and worker health. A stalled simulator should not be shown as actively live.

## 9. Native WebSocket and replay

### 9.1 Contract

`/ws?matchId=demo&since=102`

The gateway subscribes the connection to a match and streams raw JSON ball messages. Use a separate event schema for chat/commentary/status messages if added. Those messages must not increment or conflict with the ball cursor.

### 9.2 Initial connection and reconnect protocol

The hardest boundary is moving from persisted history to live notifications. Avoid reading replay first and subscribing afterward: that can lose deliveries committed during the query.

Proposed robust algorithm:

1. Validate requested match, cursor and connection policy. Register a buffering subscriber before reading the database watermark.
2. Read the latest committed sequence H for the match.
3. Query committed events with `since < seq <= H` in ascending order (internal replay can be chunked).
4. Send the replayed events while holding incoming live notifications in a bounded buffer.
5. Merge buffered committed events above the last contiguous sent sequence. Discard duplicates at or below that cursor.
6. For missing intermediate sequences, query persistent history; never send a newer ball ahead of an unresolved gap.
7. Drain and switch to live processing in a serialized connection state transition, with no subscribe/unsubscribe gap.
8. During normal streaming, detect sequence gaps and repair them from PostgreSQL. Reconcile with the persisted high-water mark periodically and after Redis reconnect, including when no later event is published.
9. On reconnect, the client sends its last **applied** sequence, not merely the last message it received.

Exactly-once network delivery is not assumed. The target is ordered, gap-free, duplicate-safe **logical application** of stored events after successful recovery. If a slow client exceeds bounded replay/queue limits, close or request explicit resynchronization; do not silently discard history.

Use heartbeat/ping-pong, cleanup on disconnect, connection limits, message validation, secure WSS, trusted-origin checks, exponential reconnect backoff and bounded buffers. Avoid placing sensitive tokens in connection URLs; protected WS policies need an explicit secure authentication mechanism.

## 10. Distributed fan-out and Redis

```mermaid
flowchart TD
    DB[(Committed ball and outbox in PostgreSQL)] --> PUB[Outbox publisher]
    PUB -->|Publish match notification| R[(Redis Pub/Sub)]
    R --> G1[Gateway instance 1]
    R --> G2[Gateway instance 2]
    G1 -->|WebSocket| F1[Fans connected to instance 1]
    G2 -->|WebSocket| F2[Fans connected to instance 2]
    DB -->|Catch-up query| G1
    DB -->|Catch-up query| G2
```

Redis is useful when fans are spread across multiple backend processes. With one backend instance, direct post-commit notification can suffice in local development, provided the same event/replay contract holds.

Redis Pub/Sub alone is ephemeral. It cannot guarantee that disconnected subscribers received a message or provide durable historical replay. The outbox recovers failed publication attempts but does not prove receipt by every fan. A publish followed by publisher crash may cause duplicate delivery. Gateways must reconcile using durable history.

Publisher implementation principles:
- Claim pending records safely across workers; preserve per-match ordering where feasible.
- Retry failed publication with backoff; measure pending age and attempts.
- Mark published only after successful publication. Consumers still deduplicate.
- Route notifications by match identifier; apply access rules and subscription isolation.
- If Redis is unavailable, preserve all match data and reconcile when connectivity returns.
- Do not use Redis as the sole scoreboard storage or sequence allocator.

## 11. AI and moderation architecture

- A common provider interface abstracts one configured LLM. It exposes commentary, grounded Q&A and moderation operations.
- Store or queue commentary work durably against a ball event; a missed Redis notification must not be the only trigger for an asynchronous job.
- Run commentary outside the delivery transaction. Persist completed commentary and publish with a distinct event type/reference.
- For Ask the Match: validate the question, load committed facts, pass only bounded relevant context to the provider, return an answer or explicit fallback. Deterministic score facts should not require an LLM.
- Treat user inputs and model output as untrusted; separate instructions from data and validate output. Do not allow the LLM unrestricted database access or access to credentials/admin actions.
- Chat is stored pending and checked by moderation; approved messages alone are eligible for public broadcast. Failed moderation holds content safely.
- Add timeouts, quotas, retry limits, safe fallback messages, provider usage/error metrics, and server-only secrets.

## 12. Security, operations and testing boundaries

Security: verify authentication and authorization at the application boundary; use a standard password-hashing library, signed and validated tokens, DTO validation, sanitized output, rate limiting, trusted origins and encrypted production transport. Use scoped user context for protected resources. Do not trust client-supplied roles, sender IDs or scoreboard values.

Operations: configure PostgreSQL/Redis connectivity, secrets, HTTP health and separate dependency readiness; monitor simulator freshness, commit-to-client latency, connection count, outbox age, replay repairs and AI errors. Define graceful shutdown, migration/backup/restore strategy and environment-specific settings. Production load and capacity are decisions to verify, not fixed numbers.

Tests: use pure deterministic engine tests, real PostgreSQL/Redis integration tests, API and raw WS contract tests, concurrency and restart/failure-injection tests, Playwright user-flow tests, and controlled load tests. Simulate a new commit during replay, Redis interruption, duplicate events and DB rollback. Assert score/cursor correctness rather than only checking status codes.

## 13. Suggested source organization (adapt to repository)

```text
apps/
  api/
    src/modules/
      auth/
      users/
      matches/
      match-engine/
      simulator/
      events/
      realtime/
      engagement/
      chat/
      ai/
      health/
    prisma/
    test/
  web/
    src/features/
      auth/
      matches/
      scoreboard/
      ball-feed/
      engagement/
      chat/
      ask/
    src/shared/
packages/
  contracts/
  cricket-domain/
infra/
tests/
  e2e/
  load/
requirements.md
architecture.md
```

No repository has been inspected for this design. Prefer existing naming conventions and module boundaries if they satisfy the requirements.

## 14. Non-negotiable architectural invariants for a coding agent

1. Match processing owns score; AI and frontend never author it.
2. Ball, scoreboard and sequence commit together.
3. Never publish uncommitted delivery state.
4. Keep the stable demo ID and distinguish cycles without resetting sequence numbers.
5. History comes from PostgreSQL; Redis distributes notifications; WebSocket delivers to browsers.
6. Reconnect from last applied ball sequence, replay in order, deduplicate and reconcile gaps.
7. Automatic/admin simulation converge on one consistent write path.
8. Authentication and admin access are enforced on the server.
9. Fan engagement remains free and non-monetary.
10. External AI failure must not stop score updates.
11. Preserve user-supplied API paths and raw WS contract.
12. Do not treat proposed stack, schema details or unsettled access policies as confirmed requirements if the existing repo contradicts them.

Open decisions: complete simulated cricket ruleset; exact unspecified HTTP responses; access policy for score-only WS and public reads; event retention and resync; deployment/load profile; selected LLM; cycle transition frame semantics. See requirements.md for the authoritative functional scope.
