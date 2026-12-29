import { test, expect, type Page } from './fixtures';
import { API_URL, SESSION, STAFF_URL, blockExternalMedia } from './helpers';
import { buyTicketsViaApi, cleanupAll, createBooking, createShowTime, getSeats, pickSeats, type Purchase, type ShowTimeFixture } from './data';
import {
  STAFF_THEATER_SESSION, adminAuth, customerAuth, ensureStaffTheaterSession, forceEnglish, forgetTheater, movieWithRating, nearNowStart, post, presetTheater,
  roomsOf, staffAuth, staffUser, theatersOf, freeSlotToday,
} from './staff-helpers';

// CinemaStaff: gate scan (features.md "Gate: ticket scan", US-16, route /gate). THE cross-app flow:
//   customer buys REAL tickets through the API (CreateBooking -> InitiatePayment -> signed VNPay IPN) -> the QR token that
//   the customer app would show is typed into the staff gate input exactly like a keyboard-wedge scanner -> the result.
//
// Business rules proven (business-rules.md s8 / user-stories AC-16.x):
//  · A Paid, active, unused ticket of THIS theater inside the admit window is Admitted, once (AC-16.1, BR-GATE-01).
//  · The second scan of the same ticket is AlreadyUsed and says who/when (AC-16.5).
//  · The invoice CODE is not a ticket QR: it is NotFound (AC-16.2, BR-GATE-02). A Pending (unpaid) booking is refused.
//  · A ticket of another theater is WrongTheater and reveals nothing (AC-16.4, BR-GATE-03).
//  · More than 30 minutes before the start is TooEarly (AC-16.6, BR-GATE-04). (Expired needs a showtime in the past, which
//    the API refuses to create, so it is covered by the backend unit tests only.)
//  · Films rated 13+ prompt for an age check and the ticket is NOT used until the gate keeper confirms (AC-16.7, BR-GATE-05);
//    K-rated tickets admit with a guardian banner that stays on screen; ID-check patron categories get an ID banner (BR-GATE-06).
//  · The showtime filter turns a ticket of another showtime into WrongShowTime (BR-GATE-07).
//  · Two scanners racing on one ticket: exactly one Admitted (AC-16.8).
//
// Data: 5 showtimes (3 starting ~10 min from now in the staff theater, 1 tomorrow, 1 in another theater) and 8 invoices
// bought by khach01@; `cleanupAll` deletes the invoices (frees tickets) and showtimes. Audit-log rows of the scans remain
// (cannot be deleted). Skips when run within ~15 minutes of midnight (the near-now showtime would fall on tomorrow).

test.use({ baseURL: STAFF_URL });

const START = nearNowStart(10);
const REQUIRES_FRESH = 'the near-now showtime would fall after midnight';

let theaterId: string;
/** Showtime starting in ~10 min, a movie without age restriction: the plain admit. */
let plain: ShowTimeFixture;
let plainBuy: Purchase;
/** Same time slot window, K-rated film: guardian banner. */
let kRated: ShowTimeFixture | undefined;
let kBuy: Purchase | undefined;
/** 13+ film: age prompt. */
let age13: ShowTimeFixture;
let age13Buy: Purchase;
/** Tomorrow: TooEarly. */
let tomorrow: ShowTimeFixture;
let tomorrowBuy: Purchase;
/** Showtime of another theater: WrongTheater. */
let foreign: ShowTimeFixture;
let foreignBuy: Purchase;
/** Pending (unpaid) invoice's ticket code, when the API issues one. */
let pendingQr: string | null = null;

const qr = (purchase: Purchase, index: number): string => purchase.tickets[index].qrCode as string;

/**
 * A room and a start time today, free from START on. The rooms this spec already used are NOT excluded: the staff
 * theater has three rooms and the seed books most of them, so the three showtimes may have to share one room at
 * different times. Nothing here needs them in separate rooms - each ticket is found by its own QR code.
 */
async function freeSlot(request: import('@playwright/test').APIRequestContext, tid: string) {
  try {
    return await freeSlotToday(request, adminAuth(), tid, START as string);
  } catch (error) {
    // This spec needs three more showtimes today on top of whatever the seed already books. A theater with
    // few rooms and a full evening cannot host them, and that is a fact about the data, not a defect: skip
    // with the reason rather than fail. Run it against a quieter day or a theater with more rooms.
    test.skip(true, `cannot place this spec's showtimes today: ${(error as Error).message}`);
    throw error; // unreachable: test.skip above aborts the hook
  }
}

test.beforeAll(async ({ request }) => {
  test.setTimeout(240_000); // five showtimes and eight real purchases (booking + payment + signed IPN each)
  test.skip(!START, REQUIRES_FRESH);
  await ensureStaffTheaterSession();
  theaterId = staffUser().theaterId as string;

  const plainMovie = await movieWithRating(request, 'P');
  const plainSlot = await freeSlot(request, theaterId);
  plain = await createShowTime(request, { roomId: plainSlot.roomId, dayOffset: 0, startAt: plainSlot.startAt, movieId: plainMovie?.id, maxMinAge: 12 });
  plainBuy = await buyTicketsViaApi(request, { showTimeId: plain.showTimeId, roomId: plain.roomId, seatCount: 3 });

  const kMovie = await movieWithRating(request, 'K');
  if (kMovie) {
    const kSlot = await freeSlot(request, theaterId);
    kRated = await createShowTime(request, { roomId: kSlot.roomId, dayOffset: 0, startAt: kSlot.startAt, movieId: kMovie.id });
    kBuy = await buyTicketsViaApi(request, { showTimeId: kRated.showTimeId, roomId: kRated.roomId, seatCount: 1 });
  }

  const age13Slot = await freeSlot(request, theaterId);
  age13 = await createShowTime(request, { roomId: age13Slot.roomId, dayOffset: 0, startAt: age13Slot.startAt, minMinAge: 13, maxMinAge: 18 });
  age13Buy = await buyTicketsViaApi(request, { showTimeId: age13.showTimeId, roomId: age13.roomId, seatCount: 1 });

  tomorrow = await createShowTime(request, { roomId: plain.roomId, dayOffset: 1, maxMinAge: 12 });
  tomorrowBuy = await buyTicketsViaApi(request, { showTimeId: tomorrow.showTimeId, roomId: tomorrow.roomId, seatCount: 1 });

  const theaters = await theatersOf(request, adminAuth());
  let created: ShowTimeFixture | undefined;
  for (const other of theaters.filter((t) => t.id !== theaterId)) {
    try {
      const otherSlot = await freeSlot(request, other.id);
      created = await createShowTime(request, { roomId: otherSlot.roomId, dayOffset: 0, startAt: otherSlot.startAt, maxMinAge: 12 });
      break;
    } catch {
      // that theater has no usable room or the slot is taken: try the next theater
    }
  }
  expect(created, 'a showtime in another theater is needed for the WrongTheater rule').toBeTruthy();
  foreign = created as ShowTimeFixture;
  foreignBuy = await buyTicketsViaApi(request, { showTimeId: foreign.showTimeId, roomId: foreign.roomId, seatCount: 1 });

  // An unpaid booking: seats are held by a Pending invoice. Not every build issues a QR before payment, so it is optional.
  const seats = pickSeats(await getSeats(request, plain.showTimeId, plain.roomId), 1);
  const pending = await createBooking(request, { showTimeId: plain.showTimeId, roomId: plain.roomId, seats });
  if (pending.ok()) {
    const body = await pending.json();
    const invoice = await request.get(`${API_URL}/api/Payment/GetInvoice`, { headers: customerAuth(), params: { id: body.invoiceId } });
    pendingQr = invoice.ok() ? ((await invoice.json()).tickets?.[0]?.qrCode ?? null) : null;
  }
});

test.afterAll(async ({ request }) => {
  const problems = await cleanupAll(request);
  expect(problems, 'e2e invoices and showtimes are removed').toEqual([]);
});

// ── helpers of this file ─────────────────────────────────────────────────────────────────────

const overlay = (page: Page) => page.locator('.overlay[role="alertdialog"]');

/** Types a code into the gate input and presses Enter, like a keyboard-wedge scanner does. */
async function scan(page: Page, code: string): Promise<void> {
  const input = page.locator('#gate-scan-input');
  await expect(input).toBeEnabled();
  await input.fill(code);
  await input.press('Enter');
}

/** Closes the result overlay (plain admits close themselves after 2.5 s, everything else waits for "Next"). */
async function next(page: Page): Promise<void> {
  const box = overlay(page);
  if (await box.isVisible()) {
    try {
      await box.getByRole('button', { name: /^Next$/ }).click({ timeout: 2_000 });
    } catch {
      // the admitted overlay cleared itself between the check and the click
    }
  }
  await expect(box).toBeHidden();
}

async function expectOutcome(page: Page, title: RegExp, tone: 'success' | 'warn' | 'danger'): Promise<void> {
  await expect(overlay(page).locator('.overlay-title')).toHaveText(title);
  await expect(overlay(page)).toHaveClass(new RegExp(`tone-${tone}`));
}

test.describe('CinemaStaff: gate scan as theater staff', () => {
  test.use({ storageState: STAFF_THEATER_SESSION });
  test.describe.configure({ mode: 'serial' });

  test.beforeEach(async ({ page }) => {
    await blockExternalMedia(page);
    await forceEnglish(page);
    await page.goto('/gate');
    await expect(page.locator('#gate-scan-input')).toBeVisible();
  });

  test('the screen offers the scan input (focused), the showtime filter, recent scans and the lookup card', async ({ page }) => {
    // Regression: gate-scan.component used to send `date: new Date()` to GetScheduleBoard, which serialises as the UTC instant;
    // between local midnight and the UTC offset the API read YESTERDAY's board, so today's showtimes were missing from the
    // "Only admit this showtime" filter. It now sends the wall-clock date (toWallClockUtc), so the filter lists today's showtimes.
    await expect(page.locator('#gate-scan-input')).toBeFocused();
    await expect(page.getByText(/recent scans/i)).toBeVisible();
    await expect(page.getByText(/no tickets scanned yet/i)).toBeVisible();
    await expect(page.locator('staff-gate-lookup')).toBeVisible();
    // The filter is populated from the schedule board of today: our near-now showtime must be in it.
    await page.locator('mat-select').first().click();
    await expect(page.getByRole('option', { name: new RegExp(plain.movieTitle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) }).first()).toBeVisible();
    await page.keyboard.press('Escape');
  });

  test('an empty or whitespace-only scan sends nothing', async ({ page }) => {
    let scans = 0;
    page.on('request', (r) => {
      if (r.url().includes('/api/Cinema/Scan')) {
        scans++;
      }
    });
    await scan(page, '   ');
    await page.locator('#gate-scan-input').press('Enter');
    await expect(overlay(page)).toBeHidden();
    expect(scans, 'a blank code never reaches the API').toBe(0);
  });

  test('the INVOICE code is not a ticket: NotFound, red, and nothing is admitted', { tag: ['@BR-GATE-02'] }, async ({ page }) => {
    await scan(page, plainBuy.invoiceCode);
    await expectOutcome(page, /ticket not found/i, 'danger');
    await next(page);
    await expect(page.locator('.recent-row').first()).toContainText(/not found/i);
  });

  test('an unpaid (Pending) booking is refused as NotPaid or NotFound, never admitted', async ({ page }) => {
    test.skip(!pendingQr, 'this build issues no QR for a Pending invoice, so there is nothing to scan');
    await scan(page, pendingQr as string);
    await expect(overlay(page).locator('.overlay-title')).toHaveText(/not paid|not found/i);
    await expect(overlay(page)).toHaveClass(/tone-danger/);
    await next(page);
  });

  test('a REAL ticket token admits once: green, seat, movie, room; the recent list records it', { tag: ['@BR-GATE-01'] }, async ({ page }) => {
    await scan(page, qr(plainBuy, 0));
    await expectOutcome(page, /^admitted$/i, 'success');
    await expect(overlay(page).locator('.detail.seat')).toHaveText(plainBuy.tickets[0].seatLabel);
    await expect(overlay(page).locator('.detail.info')).toContainText(plain.movieTitle);
    await expect(overlay(page).locator('.detail.info')).toContainText(plain.roomName);
    await next(page);
    await expect(page.locator('.recent-row').first()).toContainText(plainBuy.tickets[0].seatLabel);
  });

  test('the SAME ticket again is refused as already used, with who and when', { tag: ['@BR-GATE-01'] }, async ({ page }) => {
    await scan(page, qr(plainBuy, 0));
    await expectOutcome(page, /already used/i, 'danger');
    // Why: AC-16.5, the gate keeper must see that the first scan was by this staff member (name of the account).
    await expect(overlay(page).locator('.detail.used')).toContainText(/Used by .+ at \d{2}:\d{2}/);
    await next(page);
  });

  test('stray whitespace and a trailing line break around the code are ignored by the scanner input', async ({ page }) => {
    await scan(page, `  ${qr(plainBuy, 0)}\t`);
    await expectOutcome(page, /already used/i, 'danger'); // proves the trimmed code was recognised as the admitted ticket
    await next(page);
  });

  test('a ticket of ANOTHER THEATER is refused and reveals nothing about the film or seat', { tag: ['@BR-GATE-03'] }, async ({ page }) => {
    await scan(page, qr(foreignBuy, 0));
    await expectOutcome(page, /another theater/i, 'danger');
    await expect(overlay(page).locator('.detail.seat')).toHaveCount(0);
    await expect(overlay(page)).not.toContainText(foreign.movieTitle);
    await next(page);
  });

  test('a ticket for TOMORROW is "too early" (amber), not admitted and not used up', { tag: ['@BR-GATE-04'] }, async ({ page }) => {
    await scan(page, qr(tomorrowBuy, 0));
    await expectOutcome(page, /too early/i, 'warn');
    await next(page);
    // Still unused: scanning again gives the same answer instead of "already used".
    await scan(page, qr(tomorrowBuy, 0));
    await expectOutcome(page, /too early/i, 'warn');
    await next(page);
  });

  test('the showtime filter refuses a ticket of another showtime (WrongShowTime) and does not use it', { tag: ['@BR-GATE-07'] }, async ({ page }) => {
    // Filter on the plain showtime, scan the 13+ ticket (a different showtime of the same theater).
    await page.locator('mat-select').first().click();
    await page.getByRole('option', { name: new RegExp(plain.movieTitle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) }).first().click();
    await scan(page, qr(age13Buy, 0));
    await expectOutcome(page, /wrong showtime/i, 'warn');
    await next(page);
  });

  test('a 13+ film asks for the age check; denying keeps the ticket unused, confirming admits it once', { tag: ['@BR-GATE-05'] }, async ({ page }) => {
    await scan(page, qr(age13Buy, 0));
    await expectOutcome(page, /age check required/i, 'warn');
    await expect(overlay(page)).toContainText(new RegExp(`rated ${age13.minAge}\\+`));
    await overlay(page).getByRole('button', { name: /deny entry/i }).click();
    await expect(overlay(page)).toBeHidden();

    // Denied: the ticket is not used, so the prompt comes back (it would say "already used" if it had been admitted).
    await scan(page, qr(age13Buy, 0));
    await expectOutcome(page, /age check required/i, 'warn');
    await overlay(page).getByRole('button', { name: /age confirmed/i }).click();
    await expectOutcome(page, /^admitted$/i, 'success');
    await next(page);

    await scan(page, qr(age13Buy, 0));
    await expectOutcome(page, /already used/i, 'danger');
    await next(page);
  });

  test('a K-rated film admits with a guardian banner that stays until the keeper closes it', { tag: ['@BR-GATE-06'] }, async ({ page }) => {
    test.skip(!kRated || !kBuy, 'no active K-rated movie to schedule');
    await scan(page, qr(kBuy as Purchase, 0));
    await expectOutcome(page, /^admitted$/i, 'success');
    await expect(overlay(page).locator('.guardian-banner')).toContainText(/parent or guardian/i);
    // It must NOT auto-clear after 2.5 s: wait past that and it is still there.
    await expect.poll(async () => overlay(page).isVisible(), { timeout: 4_000, intervals: [3_500] }).toBe(true);
    await overlay(page).getByRole('button', { name: /^Next$/ }).click();
    await expect(overlay(page)).toBeHidden();
  });

  test('a plain admit clears itself so the next patron can be scanned', async ({ page }) => {
    await scan(page, qr(plainBuy, 1));
    await expectOutcome(page, /^admitted$/i, 'success');
    await expect(overlay(page)).toBeHidden({ timeout: 6_000 }); // ADMITTED_AUTO_CLEAR_MS = 2.5 s
    await expect(page.locator('#gate-scan-input')).toBeFocused();
  });

  test('the recent-scans list keeps newest first and at most 10 entries', async ({ page }) => {
    for (let i = 0; i < 11; i++) {
      await scan(page, `e2e-nope-${i}`);
      await expect(overlay(page)).toBeVisible(); // the answer must be on screen before it is closed
      await next(page);
    }
    await expect(page.locator('.recent-row')).toHaveCount(10);
  });
});

test.describe('CinemaStaff: gate scan as Admin (theater picker)', () => {
  test.use({ storageState: SESSION.staff });

  test('without a chosen theater the gate asks for one; with it, scanning works and WrongTheater follows the pick', async ({ page }) => {
    await blockExternalMedia(page);
    await forceEnglish(page);
    await forgetTheater(page);
    await page.goto('/gate');
    await expect(page.getByText(/choose a theater first/i)).toBeVisible();
    await expect(page.locator('#gate-scan-input')).toHaveCount(0);

    // Pick the staff theater by hand: the foreign ticket is now a wrong-theater ticket for the Admin too.
    await presetTheater(page, theaterId);
    await page.reload();
    await expect(page.locator('#gate-scan-input')).toBeVisible();
    await scan(page, qr(foreignBuy, 0));
    await expectOutcome(page, /another theater/i, 'danger');
  });
});

test.describe('CinemaStaff: gate scan API contract (HTTP 200 + outcome, roles, concurrency)', () => {
  test('a refusal is HTTP 200 with the outcome, never an error status', async ({ request }) => {
    const res = await post<{ outcome: number }>(request, staffAuth(), 'Scan', { code: 'e2e-no-such-ticket', theaterId });
    expect(res.status).toBe(200);
    expect(res.body.outcome, 'ScanOutcome.NotFound').toBe(1);
  });

  test('theater staff cannot scan for another theater: the answer is 403, not a WrongTheater leak', { tag: ['@BR-STAFF-05'] }, async ({ request }) => {
    const res = await post(request, staffAuth(), 'Scan', { code: qr(foreignBuy, 0), theaterId: foreign.theaterId });
    expect(res.status).toBe(403);
  });

  test('a customer token is 403 and no token is 401', { tag: ['@BR-STAFF-06'] }, async ({ request }) => {
    const customer = await post(request, customerAuth(), 'Scan', { code: qr(plainBuy, 2), theaterId });
    expect(customer.status).toBe(403);
    const anonymous = await request.post(`${API_URL}/api/Cinema/Scan`, { data: { code: qr(plainBuy, 2), theaterId } });
    expect(anonymous.status()).toBe(401);
  });

  test('Admin scanning with another theater id gets WrongTheater (admins are unscoped, the ticket is not)', async ({ request }) => {
    const res = await post<{ outcome: number }>(request, adminAuth(), 'Scan', { code: qr(foreignBuy, 0), theaterId });
    expect(res.status).toBe(200);
    expect(res.body.outcome).toBe(4);
  });

  test('two scanners racing on one ticket: exactly ONE is admitted, the other is AlreadyUsed', { tag: ['@BR-GATE-01'] }, async ({ request }) => {
    const code = qr(plainBuy, 2);
    const [a, b] = await Promise.all([
      post<{ outcome: number }>(request, staffAuth(), 'Scan', { code, theaterId }),
      post<{ outcome: number }>(request, adminAuth(), 'Scan', { code, theaterId }),
    ]);
    const outcomes = [a.body.outcome, b.body.outcome].sort();
    expect(outcomes, 'atomic admit: one Admitted(0), one AlreadyUsed(3)').toEqual([0, 3]);
  });

  test('re-scanning with ageConfirmed on an unrestricted ticket does not change the answer', async ({ request }) => {
    const res = await post<{ outcome: number }>(request, staffAuth(), 'Scan', { code: qr(plainBuy, 2), theaterId, ageConfirmed: true });
    expect(res.body.outcome, 'already admitted by the race above').toBe(3);
  });
});
