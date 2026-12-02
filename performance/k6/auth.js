// Auth load: password sign-in at a steady arrival rate, plus a few wrong-password attempts. Sign-in is the CPU-heaviest
// anonymous call (password hashing), so it saturates long before the catalog does.
//   k6 run -e ADMIN_EMAIL=... -e ADMIN_PASSWORD=... -e SHOWTIME_ID=... -e ROOM_ID=... -e USERS=20 performance/k6/auth.js
// Needs the API started with RateLimiting__AuthPermitLimit raised (default 10/min per IP would answer 429).
// The rate-limit behaviour itself is covered by api-identity-auth in e2e, not here.
import http from 'k6/http';
import { Rate } from 'k6/metrics';
import { API, USERS, checkStatus, jsonParams, provisionFixture, summaryTo, teardownFixture } from './booking-lib.js';

const loginRejected = new Rate('wrong_password_rejected');

export const options = {
  scenarios: {
    signin: {
      executor: 'constant-arrival-rate',
      // Per IP the Auth limiter allows RateLimiting__AuthPermitLimit per minute (1000 in the documented setup), and k6 is
      // ONE IP, so keep RATE * 60 below it (10/s = 600/min); a higher rate measures the limiter, not the sign-in.
      rate: parseInt(__ENV.RATE || '10', 10),
      timeUnit: '1s',
      duration: '1m',
      preAllocatedVUs: 20,
      maxVUs: 200,
    },
  },
  thresholds: {
    'http_req_duration{name:login}': ['p(95)<1500', 'p(99)<3000'],
    'http_req_failed{name:login}': ['rate<0.01'],
    wrong_password_rejected: ['rate==1'],
    checks: ['rate>0.99'],
  },
};

export function setup() {
  // Reuses the booking fixture only for its throwaway accounts (the showtime is not touched).
  return provisionFixture(USERS);
}

export default function (fixture) {
  const user = fixture.users[Math.floor(Math.random() * fixture.users.length)];

  if (Math.random() < 0.1) {
    const bad = http.post(
      `${API}/api/Identity/Login`,
      JSON.stringify({ emailOrPhone: user.email, password: 'wrong-password-1' }),
      jsonParams(null, { tags: { name: 'login_wrong' }, responseCallback: http.expectedStatuses(400, 401) }),
    );
    loginRejected.add(bad.status === 400 || bad.status === 401);
    return;
  }

  const res = http.post(
    `${API}/api/Identity/Login`,
    JSON.stringify({ emailOrPhone: user.email, password: user.password }),
    jsonParams(null, { tags: { name: 'login' } }),
  );
  checkStatus(res, 200, 'Login');
}

export function teardown(fixture) {
  teardownFixture(fixture);
}

export const handleSummary = summaryTo('auth');
