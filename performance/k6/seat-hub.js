// Seat-lock hub (SignalR, JSON protocol over WebSocket) at /hubs/booking. This is the process-local lock state the project
// notes call the first thing to measure before scaling out.
//   MODE=spread  (default) each VU holds its OWN seat: join the room, lock, unlock. Measures lock round-trip latency.
//   MODE=contend all VUs lock the SAME seat at once: exactly one may succeed, the rest get SeatLockFailed.
//   k6 run -e MODE=contend -e ADMIN_EMAIL=... -e ADMIN_PASSWORD=... -e SHOWTIME_ID=... -e ROOM_ID=... -e USERS=30 performance/k6/seat-hub.js
// Hubs read the JWT from the access_token query string, not the Authorization header. Nothing is written to the database
// (locks live in memory and vanish on disconnect); users are the same throwaway accounts as the booking scripts.
import http from 'k6/http';
import ws from 'k6/ws';
import { check } from 'k6';
import { Counter, Trend } from 'k6/metrics';
import { API, USERS, provisionFixture, summaryTo, teardownFixture } from './booking-lib.js';

const MODE = __ENV.MODE || 'spread';
const SEP = '\u001e';
const lockWon = new Counter('hub_lock_won');
const lockLost = new Counter('hub_lock_lost');
const hubError = new Counter('hub_error');
const lockMs = new Trend('hub_lock_ms', true);

export const options = MODE === 'contend'
  ? {
    scenarios: { race: { executor: 'per-vu-iterations', vus: USERS, iterations: 1, maxDuration: '1m' } },
    thresholds: { hub_lock_won: ['count==1'], hub_error: ['count==0'] },
  }
  : {
    scenarios: {
      spread: {
        executor: 'ramping-vus',
        stages: [
          { duration: '20s', target: USERS },
          { duration: '60s', target: USERS },
          { duration: '10s', target: 0 },
        ],
      },
    },
    thresholds: { hub_error: ['count==0'], hub_lock_ms: ['p(95)<300'], hub_lock_won: ['count>0'] },
  };

export function setup() {
  const fixture = provisionFixture(USERS);
  fixture.startAt = Date.now() + 3000;
  return fixture;
}

function connect(token) {
  const qs = `access_token=${encodeURIComponent(token)}`;
  const negotiated = http.post(`${API}/hubs/booking/negotiate?negotiateVersion=1&${qs}`, null, { tags: { name: 'hub_negotiate' } });
  if (negotiated.status !== 200) {
    hubError.add(1);
    return null;
  }
  const id = negotiated.json('connectionToken') || negotiated.json('connectionId');
  return `${API.replace(/^http/, 'ws')}/hubs/booking?id=${encodeURIComponent(id)}&${qs}`;
}

export default function (fixture) {
  const index = (__VU - 1) % fixture.users.length;
  const me = fixture.users[index];
  const seatId = MODE === 'contend' ? fixture.seatIds[0] : fixture.seatIds[index % fixture.seatIds.length];
  const url = connect(me.token);
  if (!url) {
    return;
  }

  let nextId = 1;
  const sentAt = {};
  let locked = false;
  const invoke = (socket, target, ...args) => {
    const invocationId = String(nextId++);
    sentAt[invocationId] = { target, at: Date.now() };
    socket.send(JSON.stringify({ type: 1, invocationId, target, arguments: args }) + SEP);
  };

  const res = ws.connect(url, { tags: { name: 'hub' } }, (socket) => {
    socket.on('open', () => socket.send(JSON.stringify({ protocol: 'json', version: 1 }) + SEP));

    socket.on('message', (data) => {
      for (const frame of String(data).split(SEP).filter(Boolean)) {
        const msg = JSON.parse(frame);
        if (msg.type === undefined) {
          // Handshake accepted: enter the room, then lock once everybody is in (contend) or straight away (spread).
          invoke(socket, 'JoinRoom', fixture.showTimeId, fixture.roomId);
        } else if (msg.type === 3) {
          const sent = sentAt[msg.invocationId];
          if (msg.error) {
            hubError.add(1);
          } else if (sent && sent.target === 'JoinRoom') {
            // setTimeout rejects 0, so the minimum is 1 ms.
            const wait = MODE === 'contend' ? Math.max(1, fixture.startAt - Date.now()) : 1;
            socket.setTimeout(() => {
              invoke(socket, 'LockSeat', fixture.showTimeId, fixture.roomId, seatId);
              // No SeatLockFailed within the window means this connection holds the seat.
              socket.setTimeout(() => {
                if (!locked) {
                  lockWon.add(1);
                  locked = true;
                }
                if (MODE === 'spread') {
                  invoke(socket, 'UnlockSeat', fixture.showTimeId, fixture.roomId, seatId);
                }
                socket.setTimeout(() => socket.close(), 200);
              }, 600);
            }, wait);
          } else if (sent && sent.target === 'LockSeat') {
            lockMs.add(Date.now() - sent.at);
          }
        } else if (msg.type === 1 && msg.target === 'SeatLockFailed') {
          locked = true; // answered, not won
          lockLost.add(1);
        } else if (msg.type === 6) {
          socket.send(JSON.stringify({ type: 6 }) + SEP);
        }
      }
    });

    socket.on('error', () => hubError.add(1));
    socket.setTimeout(() => socket.close(), 20000); // hard stop so a stuck connection cannot hang the run
  });

  check(res, { 'hub upgraded to WebSocket (101)': (r) => r && r.status === 101 });
}

export function teardown(fixture) {
  teardownFixture(fixture);
}

export const handleSummary = summaryTo(`seat-hub-${MODE}`);
