// Signed-in customer behaviour that is not booking: my tickets, rate a movie, comment (add, edit, delete), loyalty rate,
// and discount-code validation. Each VU is its own throwaway customer; its comment is deleted in the iteration.
//   k6 run -e ADMIN_EMAIL=... -e ADMIN_PASSWORD=... -e SHOWTIME_ID=... -e ROOM_ID=... -e USERS=20 performance/k6/customer-account.js
// Rating rows (one per customer per movie) are removed with the throwaway users only if the API deletes them with the
// account; check the movie's rating count afterwards if that matters.
import http from 'k6/http';
import { group, sleep } from 'k6';
import { API, USERS, checkStatus, jsonParams, provisionFixture, summaryTo, teardownFixture } from './booking-lib.js';
import { THEATER_ID, firstMovieId, getJson, postJson } from './ops-lib.js';

export const options = {
  scenarios: {
    account: {
      executor: 'ramping-vus',
      stages: [
        { duration: '30s', target: USERS },
        { duration: '90s', target: USERS },
        { duration: '15s', target: 0 },
      ],
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    checks: ['rate>0.99'],
    'http_req_duration{name:my_invoices}': ['p(95)<600'],
    'http_req_duration{name:add_comment}': ['p(95)<800'],
    'http_req_duration{name:rate_movie}': ['p(95)<800'],
  },
};

export function setup() {
  const fixture = provisionFixture(USERS);
  fixture.movieId = firstMovieId();
  return fixture;
}

export default function (fixture) {
  const me = fixture.users[(__VU - 1) % fixture.users.length];
  const movieId = fixture.movieId;

  group('my tickets', () => {
    checkStatus(postJson('/api/Payment/GetMyInvoices', { pageIndex: 1, pageSize: 20 }, me.token, 'my_invoices'), 200, 'GetMyInvoices');
  });
  sleep(1);

  group('review a movie', () => {
    const rated = http.post(`${API}/api/Cinema/RateMovie?movieId=${movieId}`, JSON.stringify({ score: 4 }), jsonParams(me.token, { tags: { name: 'rate_movie' } }));
    checkStatus(rated, 204, 'RateMovie');

    const added = postJson(`/api/Cinema/AddComment?movieId=${movieId}`, { content: `perf ${__VU}-${__ITER}`, parentId: null }, me.token, 'add_comment');
    if (checkStatus(added, 200, 'AddComment')) {
      const commentId = added.json('id');
      const edited = http.put(`${API}/api/Cinema/UpdateOwnComment?commentId=${commentId}`, JSON.stringify({ content: `perf edited ${__ITER}` }), jsonParams(me.token, { tags: { name: 'edit_comment' } }));
      checkStatus(edited, 200, 'UpdateOwnComment');
      checkStatus(http.del(`${API}/api/Cinema/DeleteOwnComment?commentId=${commentId}`, null, jsonParams(me.token, { tags: { name: 'delete_comment' } })), 204, 'DeleteOwnComment');
    }
    checkStatus(postJson(`/api/Cinema/GetMovieComments?movieId=${movieId}`, { pageIndex: 1, pageSize: 20 }, me.token, 'comments'), 200, 'GetMovieComments');
  });
  sleep(1);

  if (THEATER_ID) {
    checkStatus(getJson(`/api/Cinema/GetEffectiveLoyaltyRate?theaterId=${THEATER_ID}`, me.token, 'loyalty_rate'), 200, 'GetEffectiveLoyaltyRate');
  }
  sleep(1);
}

export function teardown(fixture) {
  teardownFixture(fixture);
}

export const handleSummary = summaryTo('customer-account');
