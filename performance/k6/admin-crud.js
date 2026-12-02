// Admin write path: create, read, update, delete cycles for the reference data the admin app edits (news, holiday,
// person, movie type, food and drink). Low traffic in production, but a write that is slow or deadlocks under a few
// concurrent admins is worth knowing. Every row is named `perf-...` and deleted in the same iteration; teardown sweeps
// any `perf-` row left by a failed iteration.
//   k6 run -e ADMIN_EMAIL=... -e ADMIN_PASSWORD=... performance/k6/admin-crud.js
import http from 'k6/http';
import { group, sleep } from 'k6';
import { API, checkStatus, jsonParams, summaryTo } from './booking-lib.js';
import { adminToken, postJson } from './ops-lib.js';

export const options = {
  scenarios: { crud: { executor: 'constant-vus', vus: parseInt(__ENV.VUS || '3', 10), duration: '90s' } },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    checks: ['rate>0.99'],
    http_req_duration: ['p(95)<1000', 'p(99)<2500'],
  },
};

// kind -> [create path, update path, delete path, list path, name field, body factory]
const KINDS = {
  News: ['CreateNews', 'UpdateNews', 'DeleteNews', 'GetNewsList', 'title', (tag, extra) => ({ title: tag, content: 'perf content', author: 'perf', isPublished: false, ...extra })],
  Person: ['CreatePerson', 'UpdatePerson', 'DeletePerson', 'GetPeople', 'name', (tag, extra) => ({ name: tag, ...extra })],
  MovieType: ['CreateMovieType', 'UpdateMovieType', 'DeleteMovieType', 'GetMovieTypes', 'name', (tag, extra) => ({ name: tag, ...extra })],
  Holiday: ['CreateHoliday', 'UpdateHoliday', 'DeleteHoliday', 'GetHolidays', 'name', (tag, extra, vu, iter) => ({
    name: tag, date: `${2060 + (vu % 30)}-${String(1 + (iter % 12)).padStart(2, '0')}-${String(1 + ((vu * 7 + iter) % 28)).padStart(2, '0')}`, priceMultiplier: 1.5, ...extra,
  })],
  FoodAndDrink: ['CreateFoodAndDrink', 'UpdateFoodAndDrink', 'DeleteFoodAndDrink', 'GetFoodAndDrinks', 'name', (tag, extra, vu, iter, data) => ({
    theaterId: data.theaterId, name: tag, price: 10000, isAvailable: true, isDrink: false, ...extra,
  })],
  // The 7th element is the prefix the teardown sweep looks for (default 'perf-').
  AgeRestriction: ['CreateAgeRestriction', 'UpdateAgeRestriction', 'DeleteAgeRestriction', 'GetAgeRestrictions', 'code', (tag, extra, vu, iter) => ({
    code: `pf${vu}x${iter}`, description: tag, minAge: 90 + (vu % 9), ...extra,
  }), 'pf'],
  SplashBanner: ['CreateSplashBanner', 'UpdateSplashBanner', 'DeleteSplashBanner', 'GetSplashBanners', 'title', (tag, extra) => ({
    title: tag, imageUrl: 'https://example.com/perf.png', startDate: '2060-01-01T00:00:00', endDate: '2060-01-02T00:00:00', isPublished: false, ...extra,
  })],
  UserType: ['CreateUserType', 'UpdateUserType', 'DeleteUserType', 'GetUserTypes', 'name', (tag, extra) => ({ name: tag, ...extra })],
  MemberShip: ['CreateMemberShip', 'UpdateMemberShip', 'DeleteMemberShip', 'GetMemberShips', 'name', (tag, extra, vu, iter) => ({
    name: tag, minPoints: 900000000 + vu * 100000 + iter * 10, maxPoints: 900000000 + vu * 100000 + iter * 10 + 5, ...extra,
  })],
  PromotionCampaign: ['CreatePromotionCampaign', 'UpdatePromotionCampaign', 'DeletePromotionCampaign', 'GetPromotionCampaigns', 'name', (tag, extra) => ({ name: tag, ...extra })],
  TimeSlot: ['CreateTimeSlot', 'UpdateTimeSlot', 'DeleteTimeSlot', 'GetTimeSlots', 'name', (tag, extra, vu, iter, data) => ({
    theaterId: data.theaterId, name: tag, startTime: `0${1 + (vu % 8)}:10`, endTime: `0${1 + (vu % 8)}:20`, ...extra,
  })],
  Template: ['CreateTemplate', 'UpdateTemplate', 'DeleteTemplate', 'GetTemplates', 'name', (tag, extra, vu, iter) => ({
    code: `perf-${vu}-${iter}`, name: tag, channel: 0, subject: 'perf', body: 'perf body', isActive: false, ...extra,
  })],
};

export function setup() {
  const admin = adminToken();
  const theater = postJson('/api/Cinema/GetTheaters', { pageIndex: 1, pageSize: 1 }, admin).json('results.0');
  return { admin, theaterId: theater.id };
}

export default function (data) {
  const { admin } = data;
  for (const [kind, [create, update, del, , , make]] of Object.entries(KINDS)) {
    group(kind, () => {
      const tag = `perf-${kind}-${__VU}-${__ITER}`;
      const created = postJson(`/api/Cinema/${create}`, make(tag, {}, __VU, __ITER, data), admin, `create_${kind}`);
      if (!checkStatus(created, 200, `${create}`)) {
        return;
      }
      const id = created.json('id');
      const updated = http.put(`${API}/api/Cinema/${update}`, JSON.stringify({ id, ...make(`${tag}-edit`, {}, __VU, __ITER, data) }), jsonParams(admin, { tags: { name: `update_${kind}` } }));
      checkStatus(updated, 200, `${update}`);
      const removed = http.del(`${API}/api/Cinema/${del}?id=${id}`, null, jsonParams(admin, { tags: { name: `delete_${kind}` } }));
      checkStatus(removed, 204, `${del}`);
    });
  }
  sleep(1);
}

export function teardown(data) {
  // Sweep rows a failed iteration left behind.
  for (const [kind, [, , del, list, field, , prefix]] of Object.entries(KINDS)) {
    const rows = postJson(`/api/Cinema/${list}`, { pageIndex: 1, pageSize: 200 }, data.admin).json('results') || [];
    for (const row of rows) {
      if (typeof row[field] === 'string' && row[field].startsWith(prefix || 'perf-')) {
        http.del(`${API}/api/Cinema/${del}?id=${row.id}`, null, jsonParams(data.admin, { tags: { name: `sweep_${kind}` } }));
      }
    }
  }
}

export const handleSummary = summaryTo('admin-crud');
