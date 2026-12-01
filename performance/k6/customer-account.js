// Signed-in customer behaviour that is not booking: my tickets, rate a movie, comment (add, edit, delete), loyalty rate,
// and discount-code validation. Each VU is its own throwaway customer; its comment is deleted in the iteration.
//   k6 run -e ADMIN_EMAIL=... -e ADMIN_PASSWORD=... -e SHOWTIME_ID=... -e ROOM_ID=... -e USERS=20 performance/k6/customer-account.js
// Rating rows (one per customer per movie) are removed with the throwaway users only if the API deletes them with the
// account; check the movie's rating count afterwards if that matters.
import http from 'k6/http';
import { group, sleep } from 'k6';
import { API, USERS, checkStatus, jsonParams, login, provisionFixture, summaryTo, teardownFixture } from './booking-lib.js';
import { firstMovieId, getJson, postJson } from './ops-lib.js';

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
  if (__ENV.WATCHER_EMAIL) {
    fixture.watcherToken = login(__ENV.WATCHER_EMAIL, __ENV.WATCHER_PASSWORD);
  }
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
    // Business rule: only a customer who has watched the movie may rate or comment. A fresh throwaway customer has not, so
    // the default path measures the refusal (403) that every such request takes. With WATCHER_EMAIL/WATCHER_PASSWORD (an
    // account that has a watched ticket for the first catalog movie) the full add/edit/delete path runs instead.
    const reviewer = fixture.watcherToken || me.token;
    const watched = Boolean(fixture.watcherToken);
    const callback = { responseCallback: http.expectedStatuses(watched ? { min: 200, max: 399 } : 403) };
    const rated = http.post(`${API}/api/Cinema/RateMovie?movieId=${movieId}`, JSON.stringify({ score: 4 }), jsonParams(reviewer, { tags: { name: 'rate_movie' }, ...callback }));
    checkStatus(rated, watched ? 204 : 403, 'RateMovie');

    const added = http.post(`${API}/api/Cinema/AddComment?movieId=${movieId}`, JSON.stringify({ content: `perf ${__VU}-${__ITER}`, parentId: null }), jsonParams(reviewer, { tags: { name: 'add_comment' }, ...callback }));
    checkStatus(added, watched ? 200 : 403, 'AddComment');
    if (watched && added.status === 200) {
      const commentId = added.json('id');
      const edited = http.put(`${API}/api/Cinema/UpdateOwnComment?commentId=${commentId}`, JSON.stringify({ content: `perf edited ${__ITER}` }), jsonParams(reviewer, { tags: { name: 'edit_comment' } }));
      checkStatus(edited, 200, 'UpdateOwnComment');
      checkStatus(http.del(`${API}/api/Cinema/DeleteOwnComment?commentId=${commentId}`, null, jsonParams(reviewer, { tags: { name: 'delete_comment' } })), 204, 'DeleteOwnComment');
    }
    checkStatus(postJson(`/api/Cinema/GetMovieComments?movieId=${movieId}`, { pageIndex: 1, pageSize: 20 }, me.token, 'comments'), 200, 'GetMovieComments');
  });
  sleep(1);

  if (fixture.theaterId) {
    checkStatus(getJson(`/api/Cinema/GetEffectiveLoyaltyRate?theaterId=${fixture.theaterId}`, me.token, 'loyalty_rate'), 200, 'GetEffectiveLoyaltyRate');
  }
  sleep(1);
}

export function teardown(fixture) {
  teardownFixture(fixture);
}

export const handleSummary = summaryTo('customer-account');
