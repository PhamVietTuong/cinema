// Contention test: USERS customers try to book the SAME seat at the same instant. Exactly one may win.
//   k6 run -e ADMIN_EMAIL=... -e ADMIN_PASSWORD=... -e SHOWTIME_ID=... -e ROOM_ID=... performance/k6/booking-contention.js
//
// Proves BR-SEAT-04 (two buyers, one seat) under real HTTP concurrency: one 200, every other request a 400
// "already booked", no 5xx, and exactly one invoice left holding the seat. A burst (not a ramp) is what exposes a race.
// Process-local seat state means this validates ONE API instance; it says nothing about a scaled-out deployment.
import http from 'k6/http';
import { sleep } from 'k6';
import {
  API, USERS, RACE_STATUSES, bookingBody, bookingLost, bookingServerError, bookingWon, countHeldInvoices,
  createBookingMs, doubleBooking, jsonParams, provisionFixture, summaryTo, teardownFixture,
} from './booking-lib.js';

export const options = {
  scenarios: {
    race: { executor: 'per-vu-iterations', vus: USERS, iterations: 1, maxDuration: '1m' },
  },
  thresholds: {
    booking_won: ['count==1'],
    booking_server_error: ['count==0'],
    double_booking: ['count==0'],
    create_booking_ms: ['p(95)<2000'],
  },
};

export function setup() {
  const fixture = provisionFixture(USERS);
  fixture.seatId = fixture.seatIds[0];
  fixture.startAt = Date.now() + 2000; // every VU waits for this instant so the requests land together
  return fixture;
}

export default function (fixture) {
  const me = fixture.users[(__VU - 1) % fixture.users.length];
  sleep(Math.max(0, (fixture.startAt - Date.now()) / 1000));

  const res = http.post(
    `${API}/api/Payment/CreateBooking`,
    JSON.stringify(bookingBody(fixture, fixture.seatId)),
    jsonParams(me.token, { responseCallback: RACE_STATUSES, tags: { name: 'create_booking' } }),
  );
  createBookingMs.add(res.timings.duration);

  if (res.status === 200) {
    bookingWon.add(1);
  } else if (res.status === 400) {
    bookingLost.add(1);
  } else {
    bookingServerError.add(1);
  }
}

export function teardown(fixture) {
  // The invariant a race can break: more than one invoice holding the same seat.
  if (countHeldInvoices(fixture) !== 1) {
    doubleBooking.add(1);
  }
  teardownFixture(fixture);
}

export const handleSummary = summaryTo('booking-contention');
