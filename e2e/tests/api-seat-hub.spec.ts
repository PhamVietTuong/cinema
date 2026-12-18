import { test, expect } from './fixtures';
import { ADMIN, API_URL, CUSTOMER, STAFF } from './helpers';
import { auth, cleanupAll, createBooking, createShowTime, getSeats, pickSeats, type Seat, type ShowTimeFixture } from './data';
import { HubClient, rawToken } from './signalr-client';

// API: the SignalR seat-lock hub (/hubs/booking) — the advisory "someone is choosing this seat" layer.
//
// Business rules proved (docs/en/01-business/business-rules.md section 1):
//   BR-SEAT-01 locks are process-local, advisory   BR-SEAT-08 a lock held by someone else blocks CreateBooking
//   BR-SEAT-09 owner-only unlock, disconnect releases, max 20 locks per connection, SeatLocked never leaks the locker
//   BR-SEAT-02 5-minute lazy expiry (Partial: see the last test)   BR-AUTH-09 hubs read the JWT from ?access_token
//
// The hub speaks plain SignalR JSON over a WebSocket; tests/signalr-client.ts is a tiny client for it (no new
// dependency). Auth: the JWT travels in the access_token query string, exactly like the browser does.
// Data: one showtime created through the admin API; every connection is closed in afterAll and cleanupAll removes the
// showtime and any invoice. Locks live in API memory only, so nothing is left in the database.

test.use({ baseURL: API_URL });
test.describe.configure({ mode: 'serial' });

let st: ShowTimeFixture;
let seats: Seat[];
const open: HubClient[] = [];
const used = new Set<string>();

async function connect(request: any, who = CUSTOMER): Promise<HubClient> {
  const token = rawToken(await auth(request, who));
  const hub = await HubClient.connect('/hubs/booking', token);
  open.push(hub);
  await hub.invoke('JoinRoom', st.showTimeId, st.roomId);
  return hub;
}

function fresh(count = 1): Seat[] {
  const picked = pickSeats(seats, count, used);
  picked.forEach((s) => used.add(s.id));
  return picked;
}

async function viewOf(request: any, seatId: string): Promise<Seat> {
  return (await getSeats(request, st.showTimeId, st.roomId)).find((s) => s.id === seatId)!;
}

test.beforeAll(async ({ request }) => {
  test.setTimeout(180_000); // also covers waiting out the auth rate limit on first login
  st = await createShowTime(request, { minSeats: 40 });
  seats = await getSeats(request, st.showTimeId, st.roomId);
});

test.afterAll(async ({ request }) => {
  for (const hub of open) {
    await hub.close();
  }
  expect(await cleanupAll(request)).toEqual([]);
});

test.describe('API: booking hub seat locks', () => {
  // ── Step 1 · Who may connect ──────────────────────────────────────────────────────────────────────
  test('the hub refuses anonymous callers and bad tokens; a JWT in the query string is accepted', { tag: ['@BR-AUTH-09'] }, async ({ request }) => {
    expect((await HubClient.negotiate('/hubs/booking', null)).status, 'no token').toBe(401);
    expect((await HubClient.negotiate('/hubs/booking', 'not.a.jwt')).status, 'garbage token').toBe(401);
    // Why: browsers cannot set headers on a WebSocket, so Program.cs reads access_token for /hubs/* paths.
    const token = rawToken(await auth(request, CUSTOMER));
    const ok = await HubClient.negotiate('/hubs/booking', token);
    expect(ok.status).toBe(200);
    expect((await ok.json()).connectionId).toBeTruthy();
  });

  // ── Step 2 · Lock, broadcast, observe ─────────────────────────────────────────────────────────────
  test('LockSeat holds the seat: others are told (seat id only), the locker is not, GetSeats shows Reserved', { tag: ['@BR-SEAT-01', '@BR-SEAT-09'] }, async ({ request }) => {
    const [seat] = fresh();
    const a = await connect(request, CUSTOMER);
    const b = await connect(request, ADMIN);

    await a.invoke('LockSeat', st.showTimeId, st.roomId, seat.id);
    const [event] = await b.waitForEvent('SeatLocked');
    // Why: the payload is the seat id and nothing else: the locker's connection id must stay private to the locker.
    expect(event.args).toEqual([seat.id]);
    expect(a.received('SeatLocked'), 'the locker does not get its own broadcast').toHaveLength(0);

    const view = await viewOf(request, seat.id);
    expect(view.isLocked).toBe(true);
    expect(view.status, 'an advisory lock shows as Reserved (1), not Occupied').toBe(1);
  });

  test('LockSeat is refused while someone else holds the seat', { tag: ['@BR-SEAT-09'] }, async ({ request }) => {
    const [seat] = fresh();
    const holder = await connect(request, CUSTOMER);
    const rival = await connect(request, ADMIN);
    await holder.invoke('LockSeat', st.showTimeId, st.roomId, seat.id);

    await rival.invoke('LockSeat', st.showTimeId, st.roomId, seat.id);
    const [failed] = await rival.waitForEvent('SeatLockFailed');
    expect(failed.args[0]).toBe(seat.id);
    expect(failed.args[1]).toBe('Seat is already locked.');

    // The same account on a second connection is a different (connection, user) pair: also refused.
    const second = await connect(request, CUSTOMER);
    await second.invoke('LockSeat', st.showTimeId, st.roomId, seat.id);
    expect((await second.waitForEvent('SeatLockFailed'))[0].args[1]).toBe('Seat is already locked.');
  });

  // ── Step 3 · Unlock is owner-only ─────────────────────────────────────────────────────────────────
  test('only the owner can unlock; a real release is broadcast to the room', { tag: ['@BR-SEAT-09'] }, async ({ request }) => {
    const [seat] = fresh();
    const owner = await connect(request, CUSTOMER);
    const other = await connect(request, ADMIN);
    await owner.invoke('LockSeat', st.showTimeId, st.roomId, seat.id);

    // Why: a non-owner unlock changes nothing and must NOT be announced (it would show a held seat as free).
    await other.invoke('UnlockSeat', st.showTimeId, st.roomId, seat.id);
    expect((await viewOf(request, seat.id)).isLocked, 'still held after a stranger tried to unlock').toBe(true);
    expect(owner.received('SeatUnlocked'), 'no broadcast for a refused unlock').toHaveLength(0);

    await owner.invoke('UnlockSeat', st.showTimeId, st.roomId, seat.id);
    await other.waitForEvent('SeatUnlocked');
    expect(other.received('SeatUnlocked')[0].args).toEqual([seat.id]);
    const view = await viewOf(request, seat.id);
    expect(view.isLocked).toBe(false);
    expect(view.status).toBe(0);

    // A released seat can be taken by someone else straight away.
    await other.invoke('LockSeat', st.showTimeId, st.roomId, seat.id);
    expect((await viewOf(request, seat.id)).isLocked).toBe(true);
  });

  test('another viewer replaying the owner connection id cannot unlock either', { tag: ['@BR-SEAT-08'] }, async ({ request }) => {
    const [seat] = fresh();
    const owner = await connect(request, CUSTOMER);
    await owner.invoke('LockSeat', st.showTimeId, st.roomId, seat.id);

    // Why: the hold belongs to the (connection, user) pair; booking with the owner's connection id from ANOTHER
    // account must neither bypass the hold nor release it.
    const replay = await createBooking(request, { showTimeId: st.showTimeId, roomId: st.roomId, seats: [seat], customer: ADMIN, connectionId: owner.connectionId });
    expect(replay.status()).toBe(400);
    expect(await replay.text()).toContain('is being held by another user.');
    expect((await viewOf(request, seat.id)).isLocked, 'the hold survived the replay').toBe(true);
  });

  // ── Step 4 · Locks block bookings (BR-SEAT-08) ────────────────────────────────────────────────────
  test('a held seat blocks CreateBooking without a connection id; the owner connection may book it', { tag: ['@BR-SEAT-08', '@BR-BOOK-02'] }, async ({ request }) => {
    const [seat] = fresh();
    const owner = await connect(request, CUSTOMER);
    const watcher = await connect(request, ADMIN);
    await owner.invoke('LockSeat', st.showTimeId, st.roomId, seat.id);

    // A direct API call cannot be the owner's, so any live lock blocks it.
    const direct = await createBooking(request, { showTimeId: st.showTimeId, roomId: st.roomId, seats: [seat], customer: ADMIN });
    expect(direct.status()).toBe(400);
    expect(await direct.text()).toContain('is being held by another user.');

    // The owner's own connection passes the check, the booking succeeds, and the room is told the seat is booked.
    const mine = await createBooking(request, { showTimeId: st.showTimeId, roomId: st.roomId, seats: [seat], customer: CUSTOMER, connectionId: owner.connectionId });
    expect(mine.status(), await mine.text()).toBe(200);
    await watcher.waitForEvent('SeatBooked');
    // SeatBooked carries the list of booked seat ids (one argument: an array).
    expect(watcher.received('SeatBooked')[0].args[0]).toEqual([seat.id]);

    const view = await viewOf(request, seat.id);
    expect(view.status, 'Pending invoice makes it Occupied').toBe(2);
    expect(view.isLocked, 'the booker\'s own advisory lock is released by the booking').toBe(false);
  });

  // ── Step 5 · Disconnect releases ──────────────────────────────────────────────────────────────────
  test('closing the connection releases every seat it held and tells the room', { tag: ['@BR-SEAT-09'] }, async ({ request }) => {
    const mine = fresh(2);
    const leaver = await connect(request, CUSTOMER);
    const stayer = await connect(request, ADMIN);
    for (const s of mine) {
      await leaver.invoke('LockSeat', st.showTimeId, st.roomId, s.id);
    }
    expect((await viewOf(request, mine[0].id)).isLocked).toBe(true);

    await leaver.close();
    await stayer.waitForEvent('SeatUnlocked', 2);
    expect(
      stayer.received('SeatUnlocked').map((e) => e.args[0]).sort(),
      'one SeatUnlocked per released seat',
    ).toEqual(mine.map((s) => s.id).sort());
    for (const s of mine) {
      expect((await viewOf(request, s.id)).isLocked).toBe(false);
    }
  });

  // ── Step 6 · At most 20 locks per connection ──────────────────────────────────────────────────────
  test('a connection can hold 20 locks; the 21st is refused', { tag: ['@BR-SEAT-09'] }, async ({ request }) => {
    const twentyOne = fresh(21);
    const hog = await connect(request, CUSTOMER);
    for (const s of twentyOne.slice(0, 20)) {
      await hog.invoke('LockSeat', st.showTimeId, st.roomId, s.id);
    }
    expect(hog.received('SeatLockFailed'), '20 locks all succeed').toHaveLength(0);

    await hog.invoke('LockSeat', st.showTimeId, st.roomId, twentyOne[20].id);
    const [failed] = await hog.waitForEvent('SeatLockFailed');
    expect(failed.args[0]).toBe(twentyOne[20].id);
    expect(failed.args[1]).toBe('Too many seats are held on this connection.');
    expect((await viewOf(request, twentyOne[20].id)).isLocked, 'the refused seat was not locked').toBe(false);

    // Releasing one frees a slot again.
    await hog.invoke('UnlockSeat', st.showTimeId, st.roomId, twentyOne[0].id);
    await hog.invoke('LockSeat', st.showTimeId, st.roomId, twentyOne[20].id);
    expect((await viewOf(request, twentyOne[20].id)).isLocked).toBe(true);
    await hog.close(); // releases the 20 locks for later tests
  });

  // ── Step 7 · TTL ──────────────────────────────────────────────────────────────────────────────────
  test('a fresh lock is live now (5-minute expiry itself is not waited for)', { tag: ['@BR-SEAT-02'] }, async ({ request }) => {
    // The TTL (5 min, lazy, not renewed by re-locking) cannot be observed without sleeping five minutes, which the
    // suite forbids. What IS observable: right after locking, GetSeats reports the seat locked; the expiry arithmetic
    // and the reaper sweep are covered by BookingServiceTests. Recorded as Partial in coverage/api.md.
    const [seat] = fresh();
    const a = await connect(request, CUSTOMER);
    await a.invoke('LockSeat', st.showTimeId, st.roomId, seat.id);
    expect((await viewOf(request, seat.id)).isLocked).toBe(true);
    // Re-locking by the owner is accepted silently and does not fail.
    await a.invoke('LockSeat', st.showTimeId, st.roomId, seat.id);
    expect(a.received('SeatLockFailed')).toHaveLength(0);
  });
});

test.describe('API: staff hub access', () => {
  test('/hubs/staff is for Admin and TheaterStaff only', { tag: ['@API-HUB-STAFF', '@BR-AUTH-10'] }, async ({ request }) => {
    expect((await HubClient.negotiate('/hubs/staff', null)).status, 'anonymous').toBe(401);
    const customer = rawToken(await auth(request, CUSTOMER));
    expect((await HubClient.negotiate('/hubs/staff', customer)).status, 'Customer is forbidden, not unauthenticated').toBe(403);
    const admin = rawToken(await auth(request, ADMIN));
    expect((await HubClient.negotiate('/hubs/staff', admin)).status).toBe(200);
  });

  test('a TheaterStaff connection can join only its own theater', { tag: ['@API-HUB-STAFF'] }, async ({ request }) => {
    let staffToken: string;
    try {
      staffToken = rawToken(await auth(request, STAFF));
    } catch (e) {
      test.skip(true, `staff@cinema.vn cannot sign in on this database (${String(e).slice(0, 80)}); see roles matrix`);
      return;
    }
    const hub = await HubClient.connect('/hubs/staff', staffToken);
    open.push(hub);
    const admin = await auth(request, ADMIN);
    const theaters = await (await request.post(`${API_URL}/api/Cinema/GetTheaters`, { headers: admin, data: { pageIndex: 1, pageSize: 50 } })).json();
    const foreign = theaters.results.find((t: any) => t.id !== st.theaterId) ?? theaters.results[0];
    // Why: JoinTheater lets Admin join any theater, everybody else only their own (HubException otherwise).
    const profile = await (await request.get(`${API_URL}/api/Identity/GetProfile`, { headers: await auth(request, STAFF) })).json();
    const other = theaters.results.find((t: any) => t.id !== profile.theaterId) ?? foreign;
    await expect(hub.invoke('JoinTheater', other.id)).rejects.toThrow();
    await expect(hub.invoke('JoinTheater', profile.theaterId)).resolves.not.toThrow();
  });
});
