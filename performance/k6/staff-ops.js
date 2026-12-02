// Staff operations: the incident log (report, list, open, resolve), the schedule board, the room seat map and the staff
// live-update hub negotiation. Uses the Admin account (it passes the StaffApp role check).
//   k6 run -e ADMIN_EMAIL=... -e ADMIN_PASSWORD=... performance/k6/staff-ops.js
// Deliberately NOT here: BlockSeat and BlockRoom. They take real seats and rooms out of sale and cancel nothing on their
// own, so a load test must not run them against a shared dev database. Incidents have no delete endpoint, so every
// iteration leaves one RESOLVED incident titled `perf-incident-...`; remove them in SQL when the table gets noisy.
import http from 'k6/http';
import { group, sleep } from 'k6';
import { API, checkStatus, jsonParams, summaryTo } from './booking-lib.js';
import { adminToken, dayRange, getJson, postJson } from './ops-lib.js';

export const options = {
  scenarios: { ops: { executor: 'constant-vus', vus: parseInt(__ENV.VUS || '5', 10), duration: '90s' } },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    checks: ['rate>0.99'],
    http_req_duration: ['p(95)<1000', 'p(99)<2500'],
  },
};

export function setup() {
  const admin = adminToken();
  const theater = postJson('/api/Cinema/GetTheaters', { pageIndex: 1, pageSize: 1 }, admin).json('results.0');
  const room = (postJson('/api/Cinema/GetRooms', { pageIndex: 1, pageSize: 200 }, admin).json('results') || []).find((r) => r.theaterId === theater.id);
  return { admin, theaterId: theater.id, roomId: room ? room.id : null };
}

export default function (data) {
  const { admin, theaterId, roomId } = data;

  group('incidents', () => {
    const reported = postJson('/api/Cinema/ReportIncident', {
      theaterId, category: 3, severity: 1, title: `perf-incident-${__VU}-${__ITER}`, description: 'k6',
    }, admin, 'report_incident');
    if (!checkStatus(reported, 200, 'ReportIncident')) {
      return;
    }
    const incidentId = reported.json('id');
    checkStatus(postJson('/api/Cinema/GetIncidents', { pageIndex: 1, pageSize: 20 }, admin, 'get_incidents'), 200, 'GetIncidents');
    checkStatus(postJson('/api/Cinema/GetIncident', { incidentId }, admin, 'get_incident'), 200, 'GetIncident');
    checkStatus(postJson('/api/Cinema/ResolveIncident', { incidentId, resolutionNote: 'k6', unblock: false }, admin, 'resolve_incident'), 200, 'ResolveIncident');
  });

  group('board', () => {
    checkStatus(postJson('/api/Cinema/GetScheduleBoard', { theaterId, date: dayRange(0).to }, admin, 'schedule_board'), 200, 'GetScheduleBoard');
    if (roomId) {
      checkStatus(getJson(`/api/Cinema/GetRoomSeatMap?roomId=${roomId}`, admin, 'room_seat_map'), 200, 'GetRoomSeatMap');
    }
    // Staff hub: negotiate only (the socket itself is the same transport as seat-hub.js).
    const negotiated = http.post(`${API}/hubs/staff/negotiate?negotiateVersion=1&access_token=${encodeURIComponent(admin)}`, null, jsonParams(null, { tags: { name: 'staff_hub_negotiate' } }));
    checkStatus(negotiated, 200, 'staff hub negotiate');
  });
  sleep(1);
}

export const handleSummary = summaryTo('staff-ops');
