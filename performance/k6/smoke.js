// Smoke test: one VU for 30 s. Proves the scripts and the API are alive before spending time on a real run, and is cheap
// enough to run on every commit. Read-only; set SHOWTIME_ID + ROOM_ID to also exercise the seat map and price endpoints.
//   k6 run performance/k6/smoke.js
import http from 'k6/http';
import { sleep } from 'k6';
import { API, browseCatalog } from './lib.js';
import { checkStatus, jsonParams, summaryTo } from './booking-lib.js';

export const options = {
  vus: 1,
  duration: '30s',
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<800'],
    checks: ['rate==1'],
  },
};

export default function () {
  browseCatalog();

  if (__ENV.SHOWTIME_ID && __ENV.ROOM_ID) {
    const seats = http.post(
      `${API}/api/Payment/GetSeats`,
      JSON.stringify({ pageIndex: 1, pageSize: 200, filters: { showTimeId: __ENV.SHOWTIME_ID, roomId: __ENV.ROOM_ID } }),
      jsonParams(null),
    );
    checkStatus(seats, 200, 'GetSeats');
    const prices = http.post(`${API}/api/Payment/GetShowTimePrices?showTimeId=${__ENV.SHOWTIME_ID}&roomId=${__ENV.ROOM_ID}`, null, jsonParams(null));
    checkStatus(prices, 200, 'GetShowTimePrices');
  }
  sleep(1);
}

export const handleSummary = summaryTo('smoke');
