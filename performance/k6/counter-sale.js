// Box office + gate: the staff counter sells a seat for cash (Paid at once), the gate finds the invoice and scans the
// ticket, then the invoice is removed so the seat is free again. Each VU owns one seat. Uses the Admin account, which
// passes the Sellers and GateKeepers role checks and may name any theater.
//   k6 run -e ADMIN_EMAIL=... -e ADMIN_PASSWORD=... -e SHOWTIME_ID=... -e ROOM_ID=... -e THEATER_ID=... -e USERS=10 performance/k6/counter-sale.js
// A refused scan is still HTTP 200 (the reason is in Outcome), so this measures latency, not whether the show has started.
import http from 'k6/http';
import { group, sleep } from 'k6';
import { API, USERS, checkStatus, jsonParams, provisionFixture, summaryTo, teardownFixture } from './booking-lib.js';
import { THEATER_ID, postJson, requireEnv } from './ops-lib.js';

export const options = {
  scenarios: {
    counter: {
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
    'http_req_duration{name:quote}': ['p(95)<800'],
    'http_req_duration{name:sell}': ['p(95)<1500', 'p(99)<3000'],
    'http_req_duration{name:lookup}': ['p(95)<600'],
    'http_req_duration{name:scan}': ['p(95)<600'],
  },
};

export function setup() {
  requireEnv('THEATER_ID');
  // Only the seats, the price category and the admin token are used; the throwaway users are not needed (USERS=1 is enough
  // for them), so seat count is checked against USERS here.
  const fixture = provisionFixture(1);
  if (fixture.seatIds.length < USERS) {
    teardownFixture(fixture);
    throw new Error(`Only ${fixture.seatIds.length} free single seats for ${USERS} VUs.`);
  }
  return fixture;
}

export default function (fixture) {
  const seatId = fixture.seatIds[(__VU - 1) % fixture.seatIds.length];
  const sale = {
    theaterId: THEATER_ID,
    showTimeId: fixture.showTimeId,
    roomId: fixture.roomId,
    seats: [{ seatId, patronCategoryId: fixture.patronCategoryId }],
    foods: [],
  };

  group('ring up', () => {
    checkStatus(postJson('/api/Cinema/GetShowtimesToday', { theaterId: THEATER_ID }, fixture.admin, 'showtimes_today'), 200, 'GetShowtimesToday');
    const quote = postJson('/api/Cinema/Quote', sale, fixture.admin, 'quote');
    if (!checkStatus(quote, 200, 'Quote')) {
      return;
    }
    const cash = Math.ceil(quote.json('finalAmount') / 1000) * 1000 + 5000;
    const sold = postJson('/api/Cinema/Sell', { ...sale, tenders: [{ method: 0, amount: cash }] }, fixture.admin, 'sell');
    if (!checkStatus(sold, 200, 'Sell')) {
      return;
    }

    const invoiceId = sold.json('invoiceId');
    group('gate', () => {
      checkStatus(postJson('/api/Cinema/Lookup', { theaterId: THEATER_ID, invoiceCode: sold.json('invoiceCode') }, fixture.admin, 'lookup'), 200, 'Lookup');
      const qr = sold.json('tickets.0.qrCode');
      if (qr) {
        checkStatus(postJson('/api/Cinema/Scan', { theaterId: THEATER_ID, showTimeId: fixture.showTimeId, code: qr, ageConfirmed: true }, fixture.admin, 'scan'), 200, 'Scan');
      }
    });

    http.del(`${API}/api/Cinema/DeleteInvoice?id=${invoiceId}`, null, jsonParams(fixture.admin, { tags: { name: 'cleanup' } }));
  });
  sleep(1);
}

export function teardown(fixture) {
  teardownFixture(fixture);
}

export const handleSummary = summaryTo('counter-sale');
