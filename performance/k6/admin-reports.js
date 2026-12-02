// Admin / reporting reads: the aggregate queries behind the dashboard and the reports pages. These scan the most data
// (invoices, tickets, audit log), so they are the first to slow down as the tables grow. Read-only; needs no setup data
// beyond an Admin login. Run it against a database with realistic volume, an empty dev DB proves nothing.
//   k6 run -e ADMIN_EMAIL=... -e ADMIN_PASSWORD=... -e THEATER_ID=... performance/k6/admin-reports.js
import { group, sleep } from 'k6';
import { checkStatus, summaryTo } from './booking-lib.js';
import { THEATER_ID, adminToken, dayRange, postJson } from './ops-lib.js';

export const options = {
  scenarios: {
    reports: { executor: 'constant-vus', vus: parseInt(__ENV.VUS || '5', 10), duration: '2m' },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    checks: ['rate>0.99'],
    'http_req_duration{name:sales}': ['p(95)<2500'],
    'http_req_duration{name:occupancy}': ['p(95)<2500'],
    'http_req_duration{name:kpis}': ['p(95)<2500'],
    'http_req_duration{name:audit_log}': ['p(95)<1500'],
    'http_req_duration{name:invoices}': ['p(95)<1500'],
    'http_req_duration{name:schedule_board}': ['p(95)<1500'],
  },
};

export function setup() {
  return { admin: adminToken() };
}

export default function ({ admin }) {
  const range = { ...dayRange(30), ...(THEATER_ID ? { theaterIds: [THEATER_ID] } : {}) };

  group('dashboard', () => {
    checkStatus(postJson('/api/Cinema/GetKpis', { ...range, groupBy: 0 }, admin, 'kpis'), 200, 'GetKpis');
    checkStatus(postJson('/api/Cinema/GetOccupancy', { ...range, groupBy: 0 }, admin, 'occupancy'), 200, 'GetOccupancy');
  });

  group('sales report, every grouping', () => {
    for (let groupBy = 0; groupBy <= 5; groupBy++) {
      checkStatus(postJson('/api/Cinema/GetSales', { ...range, groupBy }, admin, 'sales'), 200, `GetSales groupBy=${groupBy}`);
    }
  });

  group('lists', () => {
    checkStatus(postJson('/api/Cinema/GetInvoices', { pageIndex: 1, pageSize: 20 }, admin, 'invoices'), 200, 'GetInvoices');
    checkStatus(postJson('/api/Cinema/GetAuditLog', { pageIndex: 1, pageSize: 20 }, admin, 'audit_log'), 200, 'GetAuditLog');
    checkStatus(postJson('/api/Cinema/GetCommentsForModeration', { pageIndex: 1, pageSize: 20 }, admin, 'moderation'), 200, 'GetCommentsForModeration');
    if (THEATER_ID) {
      checkStatus(postJson('/api/Cinema/GetScheduleBoard', { theaterId: THEATER_ID, date: dayRange(0).to }, admin, 'schedule_board'), 200, 'GetScheduleBoard');
    }
  });
  sleep(1);
}

export const handleSummary = summaryTo('admin-reports');
