import http from 'k6/http';
import { check, sleep } from 'k6';
import { Rate, Trend } from 'k6/metrics';

const BASE_URL = __ENV.API_URL || 'http://localhost:3001';
const PASSWORD = __ENV.LOAD_TEST_PASSWORD || 'LoadTestPass123!';

// Custom efficiency metrics
const chatLatency = new Trend('crcibuzz_chat_ms', true);
const predictionLatency = new Trend('crcibuzz_prediction_ms', true);
const leaderboardLatency = new Trend('crcibuzz_leaderboard_ms', true);
const askFastLatency = new Trend('crcibuzz_ask_fast_ms', true);
const unexpectedErrors = new Rate('crcibuzz_unexpected_errors');

const SMOKE = __ENV.PROFILE === 'smoke';

export const options = {
  scenarios: {
    fan_activity: {
      executor: 'ramping-vus',
      startVUs: SMOKE ? 2 : 5,
      stages: SMOKE
        ? [
            { duration: '15s', target: 5 },
            { duration: '15s', target: 5 },
          ]
        : [
            { duration: '30s', target: 20 },
            { duration: '1m', target: 50 },
            { duration: '30s', target: 10 },
          ],
      gracefulRampDown: '10s',
    },
  },
  thresholds: {
    crcibuzz_unexpected_errors: ['rate<0.02'],
    crcibuzz_leaderboard_ms: ['p(95)<200', 'p(99)<400'],
    crcibuzz_chat_ms: ['p(95)<300'],
    crcibuzz_prediction_ms: ['p(95)<300'],
    crcibuzz_ask_fast_ms: ['p(95)<250'],
  },
};

function ensureToken(vuId) {
  const email = `k6.fan.${vuId}@example.com`;
  const name = `K6 Fan ${vuId}`;

  http.post(
    `${BASE_URL}/api/auth/signup`,
    JSON.stringify({ name, email, password: PASSWORD }),
    { headers: { 'Content-Type': 'application/json' } },
  );

  const loginRes = http.post(
    `${BASE_URL}/api/auth/login`,
    JSON.stringify({ email, password: PASSWORD }),
    { headers: { 'Content-Type': 'application/json' } },
  );

  const ok = check(loginRes, { 'login 200': (r) => r.status === 200 });
  if (!ok) {
    unexpectedErrors.add(true);
    return null;
  }
  return JSON.parse(loginRes.body).token;
}

const FAST_QUESTIONS = [
  'What is the score?',
  'What is the run rate?',
  'Who is the current striker?',
  'What are the upcoming matches?',
  'What is the weather in Tokyo?',
];

const BUCKETS = ['0-5', '6-10', '11+'];

const vuTokens = new Map();

export default function () {
  if (!vuTokens.has(__VU)) {
    const token = ensureToken(__VU);
    if (!token) {
      sleep(1);
      return;
    }
    vuTokens.set(__VU, token);
  }

  const token = vuTokens.get(__VU);
  const authHeaders = {
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
  };

  // 1. Fetch matches & identify live match
  const matchesRes = http.get(`${BASE_URL}/api/matches`);
  if (!check(matchesRes, { 'matches 200': (r) => r.status === 200 })) {
    unexpectedErrors.add(true);
    sleep(1);
    return;
  }
  const matches = JSON.parse(matchesRes.body);
  const live = matches.find((m) => m.status === 'LIVE') || matches[0];
  if (!live) {
    sleep(1);
    return;
  }

  const roll = Math.random();

  // 2. Mix real fan workloads
  if (roll < 0.30) {
    // Leaderboard read storm (both scopes)
    const scope = Math.random() < 0.6 ? 'all' : 'match';
    const res = http.get(
      `${BASE_URL}/api/matches/${live.id}/leaderboard?scope=${scope}`,
      authHeaders,
    );
    leaderboardLatency.add(res.timings.duration);
    unexpectedErrors.add(res.status !== 200);
  } else if (roll < 0.55) {
    // Fan chat message
    const res = http.post(
      `${BASE_URL}/api/matches/${live.id}/chat`,
      JSON.stringify({ text: `Great bowling! VU ${__VU} #${__ITER}` }),
      authHeaders,
    );
    chatLatency.add(res.timings.duration);
    unexpectedErrors.add(res.status !== 201 && res.status !== 200 && res.status !== 429);
  } else if (roll < 0.75) {
    // Next-over bucket prediction (400/409 expected for locked/duplicate overs)
    const nextOver = Math.min(
      live.oversPerInnings,
      Math.floor(live.score.legalBalls / 6) + 2,
    );
    const innings = nextOver > Math.floor(live.score.legalBalls / 6) + 1 ? live.score.innings : 2;
    const bucket = BUCKETS[__ITER % BUCKETS.length];
    const res = http.post(
      `${BASE_URL}/api/matches/${live.id}/predictions`,
      JSON.stringify({ innings, over: nextOver, bucket }),
      authHeaders,
    );
    predictionLatency.add(res.timings.duration);
    unexpectedErrors.add(![201, 400, 409].includes(res.status));
  } else {
    // Match Agent Q&A fast paths + guardrail refusal
    const question = FAST_QUESTIONS[__ITER % FAST_QUESTIONS.length];
    const res = http.post(
      `${BASE_URL}/api/matches/${live.id}/ask`,
      JSON.stringify({ question }),
      authHeaders,
    );
    askFastLatency.add(res.timings.duration);
    unexpectedErrors.add(res.status !== 200);
  }

  sleep(0.5 + Math.random() * 1.0);
}
