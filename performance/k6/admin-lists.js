// Every admin list / reference-data read in one sweep: the pages of CinemaAdmin and the pickers that CinemaStaff and
// CinemaUser load on start. Read-only; needs only an Admin login. A list that is slow with realistic row counts is the
// usual first sign that a store query is missing an index, a Select or a Take.
//   k6 run -e ADMIN_EMAIL=... -e ADMIN_PASSWORD=... performance/k6/admin-lists.js
import { group, sleep } from 'k6';
import { checkStatus, summaryTo } from './booking-lib.js';
import { adminToken, postJson } from './ops-lib.js';

const LISTS = [
  'Cinema/GetMovies', 'Cinema/GetTheaters', 'Cinema/GetRooms', 'Cinema/GetRoomTypes', 'Cinema/GetShowTimeList',
  'Cinema/GetShowTimes', 'Cinema/GetInvoices', 'Cinema/GetAgeRestrictions', 'Cinema/GetMovieTypes', 'Cinema/GetTemplates',
  'Cinema/GetSeatTypes', 'Cinema/GetPatronCategories', 'Cinema/GetTimeSlots', 'Cinema/GetTicketPrices',
  'Cinema/GetUserTypes', 'Cinema/GetMemberShips', 'Cinema/GetHolidays', 'Cinema/GetNewsList', 'Cinema/GetPeople',
  'Cinema/GetPromotionPrograms', 'Cinema/GetPromotionCampaigns', 'Cinema/GetSplashBanners', 'Cinema/GetFoodAndDrinks',
  'Cinema/GetMovieTypeDetails', 'Cinema/GetCommentsForModeration', 'Cinema/GetAuditLog', 'Identity/GetUsers',
];

export const options = {
  scenarios: { lists: { executor: 'constant-vus', vus: parseInt(__ENV.VUS || '5', 10), duration: '90s' } },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    checks: ['rate>0.99'],
    http_req_duration: ['p(95)<1000', 'p(99)<2500'],
  },
};

export function setup() {
  return { admin: adminToken() };
}

export default function ({ admin }) {
  group('admin lists', () => {
    for (const list of LISTS) {
      const name = list.split('/')[1];
      checkStatus(postJson(`/api/${list}`, { pageIndex: 1, pageSize: 50 }, admin, name), 200, name);
    }
  });
  sleep(1);
}

export const handleSummary = summaryTo('admin-lists');
