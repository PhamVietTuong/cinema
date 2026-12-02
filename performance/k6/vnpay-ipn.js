// VNPay IPN load: book, start a VNPay payment, then deliver the SIGNED server-to-server callback exactly as VNPay would.
// Only that callback may mark an invoice Paid (callback-authoritative), so this is the throughput test of the money path.
//   k6 run -e ADMIN_EMAIL=... -e ADMIN_PASSWORD=... -e VNPAY_HASH_SECRET=... -e USERS=10 performance/k6/vnpay-ipn.js
// Start the API with a THROWAWAY merchant, never real credentials, and pass the same secret to k6:
//   $env:Payments__VnPay__TmnCode = 'PERFTMN'; $env:Payments__VnPay__HashSecret = 'perf-only-vnpay-hash-secret-0123456789'
//   -e VNPAY_HASH_SECRET=perf-only-vnpay-hash-secret-0123456789
// Mix: 90% valid IPN (expect RspCode 00), 5% bad signature (97), 5% replay of the valid one (00 or 02, never a second payment).
import http from 'k6/http';
import { hmac } from 'k6/crypto';
import { sleep } from 'k6';
import { Rate } from 'k6/metrics';
import { API, USERS, bookingBody, checkStatus, jsonParams, provisionFixture, summaryTo, teardownFixture } from './booking-lib.js';
import { requireEnv } from './ops-lib.js';

const ipnAnsweredCorrectly = new Rate('ipn_answered_correctly');

export const options = {
  scenarios: {
    ipn: {
      executor: 'ramping-vus',
      stages: [
        { duration: '20s', target: USERS },
        { duration: '90s', target: USERS },
        { duration: '10s', target: 0 },
      ],
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    checks: ['rate>0.99'],
    ipn_answered_correctly: ['rate==1'],
    'http_req_duration{name:ipn}': ['p(95)<1000', 'p(99)<2500'],
  },
};

// Mirrors System.Net.WebUtility.UrlEncode as VnPayGateway uses it: space is '+', ' and ~ are percent-encoded.
function vnpUrlEncode(value) {
  return encodeURIComponent(value).replace(/%20/g, '+').replace(/['~]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
}

function sign(params, secret) {
  const data = Object.keys(params).sort().map((k) => `${vnpUrlEncode(k)}=${vnpUrlEncode(params[k])}`).join('&');
  return { ...params, vnp_SecureHash: hmac('sha512', secret, data, 'hex') };
}

function parseRedirect(url) {
  const out = {};
  for (const pair of url.split('?')[1].split('&')) {
    const [k, v] = pair.split('=');
    out[decodeURIComponent(k)] = decodeURIComponent((v || '').replace(/\+/g, ' '));
  }
  return out;
}

function deliver(params) {
  const qs = Object.keys(params).map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(params[k])}`).join('&');
  return http.get(`${API}/api/Payment/PaymentCallback?provider=VNPay&${qs}`, { tags: { name: 'ipn' } });
}

export function setup() {
  requireEnv('VNPAY_HASH_SECRET');
  const fixture = provisionFixture(USERS);
  if (fixture.seatIds.length < USERS) {
    teardownFixture(fixture);
    throw new Error(`Only ${fixture.seatIds.length} free single seats for ${USERS} users.`);
  }
  return fixture;
}

export default function (fixture) {
  const secret = __ENV.VNPAY_HASH_SECRET;
  const index = (__VU - 1) % fixture.users.length;
  const me = fixture.users[index];

  const created = http.post(`${API}/api/Payment/CreateBooking`, JSON.stringify({ ...bookingBody(fixture, fixture.seatIds[index]), paymentMethod: 'VNPay' }), jsonParams(me.token, { tags: { name: 'create_booking' } }));
  if (!checkStatus(created, 200, 'CreateBooking')) {
    return;
  }
  const invoiceId = created.json('invoiceId');

  const init = http.post(`${API}/api/Payment/InitiatePayment`, JSON.stringify({ invoiceId, provider: 'VNPay' }), jsonParams(me.token, { tags: { name: 'initiate_payment' } }));
  if (checkStatus(init, 200, 'InitiatePayment')) {
    const redirect = parseRedirect(init.json('redirectUrl'));
    const ok = {
      vnp_TxnRef: redirect.vnp_TxnRef,
      vnp_Amount: redirect.vnp_Amount,
      vnp_ResponseCode: '00',
      vnp_TransactionStatus: '00',
      vnp_TransactionNo: `perf${Date.now()}${__VU}${__ITER}`,
    };
    const roll = Math.random();
    if (roll < 0.05) {
      const bad = deliver({ ...sign(ok, secret), vnp_SecureHash: 'f'.repeat(128) });
      ipnAnsweredCorrectly.add(bad.status === 200 && bad.json('RspCode') === '97');
    } else {
      const first = deliver(sign(ok, secret));
      ipnAnsweredCorrectly.add(first.status === 200 && first.json('RspCode') === '00');
      if (roll > 0.95) {
        const replay = deliver(sign(ok, secret));
        ipnAnsweredCorrectly.add(replay.status === 200 && ['00', '02'].includes(replay.json('RspCode')));
      }
    }
  }

  http.del(`${API}/api/Cinema/DeleteInvoice?id=${invoiceId}`, null, jsonParams(fixture.admin, { tags: { name: 'cleanup' } }));
  sleep(1);
}

export function teardown(fixture) {
  teardownFixture(fixture);
}

export const handleSummary = summaryTo('vnpay-ipn');
