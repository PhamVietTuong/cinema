// Booking-flow load test: each VU is one customer browsing a showtime, quoting and booking ITS OWN seat, then (as admin)
// removing the invoice so the seat is free for the next iteration. No VU competes with another, so every CreateBooking
// must succeed; any 4xx/5xx here is a real failure.
//   k6 run -e ADMIN_EMAIL=... -e ADMIN_PASSWORD=... -e SHOWTIME_ID=... -e ROOM_ID=... -e USERS=20 performance/k6/booking-flow.js
// USERS must not exceed the showtime's free single seats (the script stops in setup() if it does).
import http from 'k6/http';
import { group, sleep } from 'k6';
import {
  API, USERS, bookingBody, checkStatus, jsonParams, provisionFixture, summaryTo, teardownFixture,
} from './booking-lib.js';

export const options = {
  scenarios: {
    flow: {
      executor: 'ramping-vus',
      stages: [
        { duration: '30s', target: USERS },
        { duration: '2m', target: USERS },
        { duration: '15s', target: 0 },
      ],
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    checks: ['rate>0.99'],
    'http_req_duration{name:get_seats}': ['p(95)<500'],
    'http_req_duration{name:quote_booking}': ['p(95)<800'],
    'http_req_duration{name:create_booking}': ['p(95)<1500', 'p(99)<3000'],
    'http_req_duration{name:get_invoice}': ['p(95)<500'],
  },
};

export function setup() {
  const fixture = provisionFixture(USERS);
  if (fixture.seatIds.length < USERS) {
    teardownFixture(fixture);
    throw new Error(`Only ${fixture.seatIds.length} free single seats for ${USERS} users. Lower USERS or pick an emptier showtime.`);
  }
  return fixture;
}

export default function (fixture) {
  const index = (__VU - 1) % fixture.users.length;
  const me = fixture.users[index];
  const seatId = fixture.seatIds[index];
  const body = JSON.stringify(bookingBody(fixture, seatId));
  let invoiceId = null;

  group('browse showtime', () => {
    const res = http.post(
      `${API}/api/Payment/GetSeats`,
      JSON.stringify({ pageIndex: 1, pageSize: 200, filters: { showTimeId: fixture.showTimeId, roomId: fixture.roomId } }),
      jsonParams(null, { tags: { name: 'get_seats' } }),
    );
    checkStatus(res, 200, 'GetSeats');
  });
  sleep(1);

  group('checkout', () => {
    checkStatus(http.post(`${API}/api/Payment/QuoteBooking`, body, jsonParams(me.token, { tags: { name: 'quote_booking' } })), 200, 'QuoteBooking');

    const created = http.post(`${API}/api/Payment/CreateBooking`, body, jsonParams(me.token, { tags: { name: 'create_booking' } }));
    if (checkStatus(created, 200, 'CreateBooking')) {
      invoiceId = created.json('invoiceId');
    }
  });

  if (invoiceId) {
    checkStatus(http.get(`${API}/api/Payment/GetInvoice?id=${invoiceId}`, jsonParams(me.token, { tags: { name: 'get_invoice' } })), 200, 'GetInvoice');
    // Frees the seat for the next iteration. Tagged apart so it never counts toward the booking thresholds.
    http.del(`${API}/api/Cinema/DeleteInvoice?id=${invoiceId}`, null, jsonParams(fixture.admin, { tags: { name: 'cleanup' } }));
  }
  sleep(1);
}

export function teardown(fixture) {
  teardownFixture(fixture);
}

export const handleSummary = summaryTo('booking-flow');
