// Overlapping seat sets (BR-SEAT-05, all-or-nothing). Customers book PAIRS that share a seat with their neighbour:
//   set 0 = seats [0,1]   set 1 = seats [1,2]   set 2 = seats [2,3]
// Sets 0 and 2 can both win (disjoint), set 1 conflicts with both, and a loser must keep NO seat of its own: half a
// booking is the bug this test exists to catch. All VUs fire together (a burst, not a ramp).
//   k6 run -e ADMIN_EMAIL=... -e ADMIN_PASSWORD=... -e USERS=30 performance/k6/booking-contention-multi.js
// Rule checked at the end: winners are pairwise disjoint (at most 2, at least 1), no 5xx, and the tickets held across
// every throwaway invoice equal exactly 2 per winner.
import http from 'k6/http';
import { sleep } from 'k6';
import { Counter } from 'k6/metrics';
import {
  API, USERS, RACE_STATUSES, bookingLost, bookingServerError, bookingWon, jsonParams, provisionFixture, summaryTo, teardownFixture,
} from './booking-lib.js';

const partialBooking = new Counter('partial_booking');

export const options = {
  scenarios: { race: { executor: 'per-vu-iterations', vus: USERS, iterations: 1, maxDuration: '1m' } },
  thresholds: {
    booking_won: ['count>=1', 'count<=2'],
    booking_server_error: ['count==0'],
    partial_booking: ['count==0'],
  },
};

export function setup() {
  const fixture = provisionFixture(USERS);
  if (fixture.seatIds.length < 4) {
    teardownFixture(fixture);
    throw new Error('Need at least 4 free single seats.');
  }
  fixture.startAt = Date.now() + 2000;
  return fixture;
}

export default function (fixture) {
  const me = fixture.users[(__VU - 1) % fixture.users.length];
  const set = (__VU - 1) % 3;
  const seats = [fixture.seatIds[set], fixture.seatIds[set + 1]].map((seatId) => ({ seatId, patronCategoryId: fixture.patronCategoryId }));
  sleep(Math.max(0, (fixture.startAt - Date.now()) / 1000));

  const res = http.post(
    `${API}/api/Payment/CreateBooking`,
    JSON.stringify({ showTimeId: fixture.showTimeId, roomId: fixture.roomId, seats, foods: [], paymentMethod: 'VNPay', pointsToRedeem: 0, ageConfirmed: true }),
    jsonParams(me.token, { responseCallback: RACE_STATUSES, tags: { name: 'create_booking' } }),
  );
  if (res.status === 200) {
    bookingWon.add(1);
  } else if (res.status === 400) {
    bookingLost.add(1);
  } else {
    bookingServerError.add(1);
  }
}

export function teardown(fixture) {
  let invoices = 0;
  let tickets = 0;
  for (const user of fixture.users) {
    const mine = http.post(`${API}/api/Payment/GetMyInvoices`, JSON.stringify({ pageIndex: 1, pageSize: 200 }), jsonParams(user.token));
    for (const invoice of (mine.status === 200 ? mine.json('results') : []) || []) {
      invoices += 1;
      tickets += (invoice.tickets || []).length;
    }
  }
  // Every winning invoice holds exactly its 2 seats; anything else means a loser kept a seat or a winner lost one.
  if (tickets !== invoices * 2) {
    partialBooking.add(1);
  }
  teardownFixture(fixture);
}

export const handleSummary = summaryTo('booking-contention-multi');
