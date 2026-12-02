// Admin write path for the two heaviest management screens: users (create, update, deactivate) and showtimes (create,
// update, delete: the overlap, turnover and price checks make CreateShowTime the most expensive admin write). Each VU
// works on a far-future day of its own so the cycles never collide with each other or with the seeded grid, and removes
// what it made in the same iteration; teardown sweeps `perf-` users left by a failed one.
//   k6 run -e ADMIN_EMAIL=... -e ADMIN_PASSWORD=... performance/k6/admin-users-showtimes.js
// Users cannot be hard-deleted (DeleteUser deactivates), so every run leaves a few Inactive `perf-user-...` rows; clear
// them in SQL if the Users list gets noisy.
import http from 'k6/http';
import { group, sleep } from 'k6';
import { API, checkStatus, jsonParams, summaryTo } from './booking-lib.js';
import { adminToken, postJson } from './ops-lib.js';

export const options = {
  scenarios: { admin: { executor: 'constant-vus', vus: parseInt(__ENV.VUS || '3', 10), duration: '90s' } },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    checks: ['rate>0.99'],
    'http_req_duration{name:create_showtime}': ['p(95)<2000'],
    'http_req_duration{name:update_showtime}': ['p(95)<2000'],
    'http_req_duration{name:create_user}': ['p(95)<1500'],
    'http_req_duration{name:update_user}': ['p(95)<1000'],
  },
};

function localIso(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:00`;
}

export function setup() {
  const admin = adminToken();
  const page = (path) => postJson(path, { pageIndex: 1, pageSize: 200 }, admin).json('results') || [];
  const theaters = page('/api/Cinema/GetTheaters');
  const theaterOk = Object.fromEntries(theaters.filter((t) => t.isActive).map((t) => [t.id, true]));
  const room = page('/api/Cinema/GetRooms').find((r) => r.status === 0 && theaterOk[r.theaterId] && r.seatCount >= 40);
  const movie = page('/api/Cinema/GetMovies').find((m) => m.isActive && m.duration > 0 && !m.endDate);
  const customerType = page('/api/Cinema/GetUserTypes').find((t) => t.name === 'Customer');
  return { admin, roomId: room.id, movieId: movie.id, duration: movie.duration, customerTypeId: customerType.id };
}

export default function (data) {
  const { admin } = data;

  group('showtime lifecycle', () => {
    // A day far beyond the seeded grid, one per VU; the hour moves with the iteration so repeated cycles differ.
    const start = new Date();
    start.setDate(start.getDate() + 120 + __VU);
    start.setHours(8 + (__ITER % 12), 0, 0, 0);
    const end = new Date(start.getTime() + (data.duration + 5) * 60000);
    const body = (s, e, extra) => ({ movieId: data.movieId, roomId: data.roomId, startTime: localIso(s), endTime: localIso(e), projectionForm: 1, showTimeType: 0, isActive: true, basePrice: 0, ...extra });

    const created = postJson('/api/Cinema/CreateShowTime', body(start, end), admin, 'create_showtime');
    if (!checkStatus(created, 200, 'CreateShowTime')) {
      return;
    }
    const id = created.json('id');
    checkStatus(postJson('/api/Cinema/GetShowTimeList', { pageIndex: 1, pageSize: 50 }, admin, 'list_showtimes'), 200, 'GetShowTimeList');
    const updated = http.put(`${API}/api/Cinema/UpdateShowTime`, JSON.stringify({ id, ...body(start, end, { basePrice: 1000 }) }), jsonParams(admin, { tags: { name: 'update_showtime' } }));
    checkStatus(updated, 200, 'UpdateShowTime');
    checkStatus(http.del(`${API}/api/Cinema/DeleteShowTime?id=${id}`, null, jsonParams(admin, { tags: { name: 'delete_showtime' } })), 204, 'DeleteShowTime');
  });

  group('user lifecycle', () => {
    const tag = `perf-user-${__VU}-${__ITER}-${Date.now()}`;
    const phone = '09' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0');
    const created = postJson('/api/Identity/CreateUser', { name: tag, email: `${tag}@perf.test`, phone, password: 'Perf@12345', userTypeId: data.customerTypeId, theaterId: null, status: 0 }, admin, 'create_user');
    if (!checkStatus(created, 200, 'CreateUser')) {
      return;
    }
    const id = created.json('id');
    checkStatus(postJson('/api/Identity/GetUsers', { pageIndex: 1, pageSize: 50, filters: { search: tag } }, admin, 'list_users'), 200, 'GetUsers');
    checkStatus(postJson('/api/Identity/UpdateUser', { id, name: `${tag}-edit`, phone, userTypeId: data.customerTypeId, theaterId: null, status: 0 }, admin, 'update_user'), 200, 'UpdateUser');
    checkStatus(http.post(`${API}/api/Identity/DeleteUser?id=${id}`, null, jsonParams(admin, { tags: { name: 'delete_user' } })), 204, 'DeleteUser');
  });
  sleep(1);
}

export const handleSummary = summaryTo('admin-users-showtimes');
