import http from 'k6/http';
import { check, sleep } from 'k6';
import { Rate, Trend } from 'k6/metrics';

const BASE_URL = __ENV.API_URL || 'http://localhost:3001';
const PASSWORD = __ENV.LOAD_TEST_PASSWORD || 'LoadTestPass123!';

const burstWriteMs = new Trend('crcibuzz_burst_write_ms', true);
const conflictCount = new Rate('crcibuzz_expected_conflicts');
const serverErrors = new Rate('crcibuzz_server_errors');

export const options = {
  scenarios: {
    poll_and_chat_burst: {
      executor: 'constant-vus',
      vus: Number(__ENV.BURST_VUS || 20),
      duration: __ENV.BURST_DURATION || '30s',
    },
  },
  thresholds: {
    crcibuzz_server_errors: ['rate<0.01'],
    crcibuzz_burst_write_ms: ['p(95)<350'],
  },
};

const tokens = new Map();

function getToken(vu) {
  if (tokens.has(vu)) return tokens.get(vu);
  const email = `k6.burst.${vu}@example.com`;
  http.post(
    `${BASE_URL}/api/auth/signup`,
    JSON.stringify({ name: `Burst Fan ${vu}`, email, password: PASSWORD }),
    { headers: { 'Content-Type': 'application/json' } },
  );
  const res = http.post(
    `${BASE_URL}/api/auth/login`,
    JSON.stringify({ email, password: PASSWORD }),
    { headers: { 'Content-Type': 'application/json' } },
  );
  if (res.status !== 200) return null;
  const tok = JSON.parse(res.body).token;
  tokens.set(vu, tok);
  return tok;
}

export default function () {
  const token = getToken(__VU);
  if (!token) {
    serverErrors.add(true);
    return;
  }
  const auth = {
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
  };

  const matchesRes = http.get(`${BASE_URL}/api/matches`);
  if (matchesRes.status !== 200) {
    serverErrors.add(true);
    return;
  }
  const live = JSON.parse(matchesRes.body).find((m) => m.status === 'LIVE');
  if (!live) {
    sleep(0.5);
    return;
  }

  // Burst prediction vote on final over of innings 2
  const predRes = http.post(
    `${BASE_URL}/api/matches/${live.id}/predictions`,
    JSON.stringify({ innings: 2, over: live.oversPerInnings, bucket: '6-10' }),
    auth,
  );
  burstWriteMs.add(predRes.timings.duration);
  conflictCount.add(predRes.status === 409 || predRes.status === 400);
  serverErrors.add(predRes.status >= 500);
  check(predRes, { 'prediction valid status': (r) => [201, 400, 409].includes(r.status) });

  // Confirm personal picks read + leaderboard read stay fast under burst
  const meRes = http.get(`${BASE_URL}/api/matches/${live.id}/predictions/me`, auth);
  serverErrors.add(meRes.status >= 500);

  const boardRes = http.get(
    `${BASE_URL}/api/matches/${live.id}/leaderboard?scope=all`,
    auth,
  );
  serverErrors.add(boardRes.status >= 500);

  sleep(0.3);
}
