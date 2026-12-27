const API_URL = process.env.API_URL || 'http://localhost:3001';
const VUS = Number(process.env.VUS || 30);
const DURATION_SEC = Number(process.env.DURATION_SEC || 25);
const PASSWORD = 'LoadTestPass123!';

const FAST_QUESTIONS = [
  'What is the score?',
  'What is the run rate?',
  'Who is the current striker?',
  'Who is bowling?',
  'What are the upcoming matches?',
  'What is the weather in Tokyo?',
];

const BUCKETS = ['0-5', '6-10', '11+'];

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return Number(sorted[idx].toFixed(1));
}

function makeStats() {
  return { latencies: [], statuses: {}, total: 0, errors: 0 };
}

function record(bucket, ms, status, isUnexpectedError) {
  bucket.latencies.push(ms);
  bucket.statuses[status] = (bucket.statuses[status] || 0) + 1;
  bucket.total += 1;
  if (isUnexpectedError) bucket.errors += 1;
}

const metrics = {
  matches: makeStats(),
  leaderboardAll: makeStats(),
  leaderboardMatch: makeStats(),
  predictions: makeStats(),
  myPredictions: makeStats(),
  chat: makeStats(),
  ask: makeStats(),
};

async function timedFetch(url, options) {
  const start = performance.now();
  try {
    const res = await fetch(url, options);
    const ms = performance.now() - start;
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      // ignore non-JSON
    }
    return { status: res.status, ms, json };
  } catch (err) {
    return { status: 'ERR', ms: performance.now() - start, json: null, err: err.message };
  }
}

async function createFanSession(id) {
  const email = `load.fan.${Date.now()}.${id}@example.com`;
  const name = `Load Fan ${id}`;
  await timedFetch(`${API_URL}/api/auth/signup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, email, password: PASSWORD }),
  });
  const login = await timedFetch(`${API_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  if (login.status !== 200 || !login.json?.token) return null;
  return { token: login.json.token, id, name };
}

async function runVu(vu, stopAt) {
  const auth = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${vu.token}`,
  };
  let iter = 0;

  while (Date.now() < stopAt) {
    const mRes = await timedFetch(`${API_URL}/api/matches`);
    record(metrics.matches, mRes.ms, mRes.status, mRes.status !== 200);
    const live = Array.isArray(mRes.json)
      ? mRes.json.find((m) => m.status === 'LIVE') || mRes.json[0]
      : null;

    if (!live) {
      await new Promise((r) => setTimeout(r, 300));
      continue;
    }

    const roll = Math.random();
    if (roll < 0.25) {
      const r = await timedFetch(
        `${API_URL}/api/matches/${live.id}/leaderboard?scope=all`,
        { headers: auth },
      );
      record(metrics.leaderboardAll, r.ms, r.status, r.status !== 200);
    } else if (roll < 0.40) {
      const r = await timedFetch(
        `${API_URL}/api/matches/${live.id}/leaderboard?scope=match`,
        { headers: auth },
      );
      record(metrics.leaderboardMatch, r.ms, r.status, r.status !== 200);
    } else if (roll < 0.58) {
      const r = await timedFetch(`${API_URL}/api/matches/${live.id}/chat`, {
        method: 'POST',
        headers: auth,
        body: JSON.stringify({ text: `Great shot from Fan ${vu.id}! #${iter}` }),
      });
      record(
        metrics.chat,
        r.ms,
        r.status,
        ![200, 201, 429].includes(r.status),
      );
    } else if (roll < 0.78) {
      const curOver = Math.floor(live.score.legalBalls / 6) + 1;
      const targetOver = Math.min(live.oversPerInnings, curOver + 1);
      const targetInnings =
        targetOver > curOver ? live.score.innings : Math.min(2, live.score.innings + 1);
      const bucket = BUCKETS[iter % BUCKETS.length];
      const r = await timedFetch(`${API_URL}/api/matches/${live.id}/predictions`, {
        method: 'POST',
        headers: auth,
        body: JSON.stringify({ innings: targetInnings, over: targetOver, bucket }),
      });
      record(
        metrics.predictions,
        r.ms,
        r.status,
        ![201, 400, 409].includes(r.status),
      );

      const me = await timedFetch(
        `${API_URL}/api/matches/${live.id}/predictions/me`,
        { headers: auth },
      );
      record(metrics.myPredictions, me.ms, me.status, me.status !== 200);
    } else {
      const question = FAST_QUESTIONS[iter % FAST_QUESTIONS.length];
      const r = await timedFetch(`${API_URL}/api/matches/${live.id}/ask`, {
        method: 'POST',
        headers: auth,
        body: JSON.stringify({ question }),
      });
      record(metrics.ask, r.ms, r.status, r.status !== 200);
    }

    iter += 1;
    await new Promise((r) => setTimeout(r, 150 + Math.random() * 250));
  }
}

async function main() {
  console.log(`Starting load simulation: VUs=${VUS}, duration=${DURATION_SEC}s, target=${API_URL}`);
  const sessions = [];
  // Stagger signup/login in batches of 5 to avoid tripping auth rate limiter
  for (let i = 0; i < VUS; i += 5) {
    const batch = [];
    for (let j = i; j < Math.min(i + 5, VUS); j += 1) {
      batch.push(createFanSession(j + 1));
    }
    const created = await Promise.all(batch);
    sessions.push(...created.filter(Boolean));
  }
  console.log(`Authenticated virtual fans ready: ${sessions.length}/${VUS}`);
  if (sessions.length === 0) {
    console.error('No virtual fans could authenticate. Check API logs.');
    process.exit(1);
  }

  const startedAt = Date.now();
  const stopAt = startedAt + DURATION_SEC * 1000;
  await Promise.all(sessions.map((vu) => runVu(vu, stopAt)));
  const elapsedSec = (Date.now() - startedAt) / 1000;

  let totalReqs = 0;
  let totalErrors = 0;

  const rows = Object.entries(metrics).map(([name, m]) => {
    const sorted = [...m.latencies].sort((a, b) => a - b);
    const avg =
      sorted.length > 0
        ? Number((sorted.reduce((a, b) => a + b, 0) / sorted.length).toFixed(1))
        : 0;
    totalReqs += m.total;
    totalErrors += m.errors;
    return {
      endpoint: name,
      reqs: m.total,
      avg_ms: avg,
      p50_ms: percentile(sorted, 50),
      p95_ms: percentile(sorted, 95),
      p99_ms: percentile(sorted, 99),
      unexpected_errs: m.errors,
      statuses: JSON.stringify(m.statuses),
    };
  });

  console.log(`\n=== LOAD SIMULATION REPORT (${elapsedSec.toFixed(1)}s) ===`);
  console.table(rows);
  console.log(
    `Total requests: ${totalReqs} | Throughput: ${(totalReqs / elapsedSec).toFixed(1)} req/s | Unexpected error rate: ${((totalErrors / Math.max(1, totalReqs)) * 100).toFixed(2)}%`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
