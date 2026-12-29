import { test, expect, type Page } from './fixtures';
import { API_URL, SESSION, STAFF_URL, blockExternalMedia } from './helpers';
import { buyTicketsViaApi, cleanupAll, createShowTime, type Purchase, type ShowTimeFixture } from './data';
import {
  STAFF_THEATER_SESSION, adminAuth, customerAuth, ensureStaffTheaterSession, forceEnglish, forgetTheater, movieWithRating, nearNowStart, post, staffAuth,
  staffUser, theatersOf, userFromSession, freeSlotToday,
} from './staff-helpers';

// CinemaStaff: gate lookup (features.md "Gate: lookup", US-17, card "Booking lookup" on /gate).
// When a QR will not scan, the gate keeper finds the paid tickets of TODAY for the theater by invoice code or phone and
// admits them one by one.
//
// Business rules proven (AC-17.1, AC-17.2, theater scoping):
//  · One of invoice code / phone is required: an empty search sends nothing (API: 400).
//  · Results are grouped per invoice, the customer phone is MASKED (only the last digits stay), and only tickets of the
//    staff member's own theater are returned (another theater's invoice is an empty result, not a leak).
//  · "Admit" in the list runs the same atomic Scan as the QR input: once admitted the ticket is Used, a second admit is impossible.
//  · The invoice status pill goes Not used -> Partly used -> Used as the tickets are admitted.
//
// Data: one showtime today (~10 min from now) in the staff theater and one in another theater, two invoices by khach01@.
// `cleanupAll` removes them; the gate-scan audit rows remain. Skips close to midnight (the showtime must be today).

test.use({ baseURL: STAFF_URL });

const START = nearNowStart(10);
let theaterId: string;
let show: ShowTimeFixture;
let buy: Purchase;
let foreignBuy: Purchase;
let customerPhone: string;
let foreignTheaterId: string;

test.beforeAll(async ({ request }) => {
  test.setTimeout(180_000);
  test.skip(!START, 'the near-now showtime would fall after midnight');
  await ensureStaffTheaterSession();
  theaterId = staffUser().theaterId as string;
  customerPhone = userFromSession(SESSION.user).phone ?? '';

  const movie = await movieWithRating(request, 'P');
  const slot = await freeSlotToday(request, adminAuth(), theaterId, START as string);
  show = await createShowTime(request, { roomId: slot.roomId, dayOffset: 0, startAt: slot.startAt, movieId: movie?.id, maxMinAge: 12 });
  buy = await buyTicketsViaApi(request, { showTimeId: show.showTimeId, roomId: show.roomId, seatCount: 2 });

  let created: ShowTimeFixture | undefined;
  for (const other of (await theatersOf(request, adminAuth())).filter((t) => t.id !== theaterId)) {
    try {
      const otherSlot = await freeSlotToday(request, adminAuth(), other.id, START as string);
      created = await createShowTime(request, { roomId: otherSlot.roomId, dayOffset: 0, startAt: otherSlot.startAt, maxMinAge: 12 });
      break;
    } catch {
      // no usable room in that theater: try the next one
    }
  }
  expect(created, 'a showtime in another theater is needed to prove the theater scoping').toBeTruthy();
  foreignTheaterId = (created as ShowTimeFixture).theaterId;
  foreignBuy = await buyTicketsViaApi(request, { showTimeId: (created as ShowTimeFixture).showTimeId, roomId: (created as ShowTimeFixture).roomId, seatCount: 1 });
});

test.afterAll(async ({ request }) => {
  expect(await cleanupAll(request), 'e2e invoices and showtimes are removed').toEqual([]);
});

const lookupCard = (page: Page) => page.locator('staff-gate-lookup');

async function search(page: Page, field: 'invoice' | 'phone', value: string): Promise<void> {
  const card = lookupCard(page);
  await card.locator('#gate-lookup-invoice').fill(field === 'invoice' ? value : '');
  await card.locator('#gate-lookup-phone').fill(field === 'phone' ? value : '');
  await card.getByRole('button', { name: /^search$/i }).click();
}

test.describe('CinemaStaff: gate lookup as theater staff', () => {
  test.use({ storageState: STAFF_THEATER_SESSION });
  test.describe.configure({ mode: 'serial' });

  test.beforeEach(async ({ page }) => {
    await blockExternalMedia(page);
    await forceEnglish(page);
    await page.goto('/gate');
    await expect(lookupCard(page)).toBeVisible();
  });

  test('the card explains the scope and starts with no result and no empty-state noise', async ({ page }) => {
    await expect(lookupCard(page).getByText(/shows today's paid tickets for this theater/i)).toBeVisible();
    await expect(lookupCard(page).locator('.invoice')).toHaveCount(0);
    await expect(lookupCard(page).getByText(/no matching tickets/i)).toHaveCount(0);
  });

  test('searching with both fields empty sends no request', { tag: ['@BR-GATE-09'] }, async ({ page }) => {
    let calls = 0;
    page.on('request', (r) => {
      if (r.url().includes('/api/Cinema/Lookup')) {
        calls++;
      }
    });
    await lookupCard(page).getByRole('button', { name: /^search$/i }).click();
    await expect(lookupCard(page).locator('.invoice')).toHaveCount(0);
    expect(calls, 'the form is validated client-side').toBe(0);
  });

  test('an unknown invoice code gives the empty state', async ({ page }) => {
    await search(page, 'invoice', 'INV-DOES-NOT-EXIST-0000');
    await expect(lookupCard(page).getByText(/no matching tickets for today/i)).toBeVisible();
  });

  test('another theater\'s invoice is NOT found (theater scoping), even with the exact code', { tag: ['@BR-STAFF-05'] }, async ({ page }) => {
    await search(page, 'invoice', foreignBuy.invoiceCode);
    await expect(lookupCard(page).getByText(/no matching tickets for today/i)).toBeVisible();
    await expect(lookupCard(page).locator('.invoice')).toHaveCount(0);
  });

  test('by invoice code: one group with both tickets, masked phone, "not used"', { tag: ['@BR-GATE-09'] }, async ({ page }) => {
    await search(page, 'invoice', buy.invoiceCode);
    const invoice = lookupCard(page).locator('.invoice');
    await expect(invoice).toHaveCount(1);
    await expect(invoice.locator('.invoice-head')).toContainText(buy.invoiceCode);
    await expect(invoice.locator('.invoice-head')).toContainText(/2 ticket/i);
    await expect(invoice.locator('.ticket-row')).toHaveCount(2);
    for (const ticket of buy.tickets) {
      await expect(invoice.locator('.ticket-row', { hasText: ticket.seatLabel })).toContainText(show.movieTitle);
    }
    await expect(invoice.locator('.ad-pill').first()).toHaveText(/not used/i);
    // The phone is masked: stars, and the full number is never shown.
    await expect(invoice.locator('.invoice-head small')).toContainText('*');
    if (customerPhone) {
      await expect(invoice.locator('.invoice-head')).not.toContainText(customerPhone);
    }
  });

  test('by phone: the customer\'s paid invoice of today is in the list', async ({ page }) => {
    test.skip(!customerPhone, 'the customer account has no phone number');
    await search(page, 'phone', customerPhone);
    await expect(lookupCard(page).locator('.invoice', { hasText: buy.invoiceCode })).toBeVisible();
    await expect(lookupCard(page).locator('.invoice', { hasText: foreignBuy.invoiceCode }), 'the other theater stays hidden').toHaveCount(0);
  });

  /**
   * The gate admits only inside the 30-minute window before the start (ScanOutcome.TooEarly). On a day when
   * the seeded schedule books every room near now, freeSlotToday has to place our showtime further out, and
   * Admit then correctly answers "Too early to enter" - a different rule, covered by staff-gate-scan. Both
   * the admit test and the one that reads its result need this, so neither reports a failure for it.
   */
  function skipOutsideAdmitWindow(): void {
    const minutesOut = Math.round((new Date(show.startTime).getTime() - Date.now()) / 60_000);
    test.skip(minutesOut > 30, `the showtime starts in ${minutesOut} min, past the gate's 30-minute admit window`);
  }

  test('Admit runs the atomic scan: ticket by ticket, the invoice goes partly used then used', { tag: ['@BR-GATE-01'] }, async ({ page }) => {
    skipOutsideAdmitWindow();
    await search(page, 'invoice', buy.invoiceCode);
    const invoice = lookupCard(page).locator('.invoice');
    const first = invoice.locator('.ticket-row').nth(0);
    const second = invoice.locator('.ticket-row').nth(1);

    await first.getByRole('button', { name: /^admit$/i }).click();
    await expect(first.locator('cl-status-pill')).toHaveText(/admitted/i);
    await expect(first.getByRole('button')).toBeDisabled();
    await expect(invoice.locator('.invoice-head .ad-pill')).toHaveText(/partly used/i);

    await second.getByRole('button', { name: /^admit$/i }).click();
    await expect(second.locator('cl-status-pill')).toHaveText(/admitted/i);
    await expect(invoice.locator('.invoice-head .ad-pill')).toHaveText(/^used$/i);
  });

  test('after admitting, a fresh lookup shows both tickets as Used and nothing can be admitted twice', async ({ page, request }) => {
    skipOutsideAdmitWindow(); // it reads what the test above admitted
    await search(page, 'invoice', buy.invoiceCode);
    const rows = lookupCard(page).locator('.invoice .ticket-row');
    await expect(rows).toHaveCount(2);
    for (let i = 0; i < 2; i++) {
      await expect(rows.nth(i).locator('.ad-pill')).toHaveText(/^used$/i);
      await expect(rows.nth(i).getByRole('button')).toBeDisabled();
    }
    // And the scan endpoint agrees: AlreadyUsed(3), not a second admit.
    const again = await post<{ outcome: number }>(request, staffAuth(), 'Scan', { code: buy.tickets[0].qrCode, theaterId });
    expect(again.body.outcome).toBe(3);
  });
});

test.describe('CinemaStaff: gate lookup as Admin', () => {
  test.use({ storageState: SESSION.staff });

  test('an Admin needs a chosen theater: the gate (and so the lookup) is hidden until one is picked', async ({ page }) => {
    await blockExternalMedia(page);
    await forceEnglish(page);
    await forgetTheater(page);
    await page.goto('/gate');
    await expect(page.getByText(/choose a theater first/i)).toBeVisible();
    await expect(page.locator('staff-gate-lookup')).toHaveCount(0);
  });
});

test.describe('CinemaStaff: gate lookup API contract', () => {
  test('neither code nor phone is a 400', { tag: ['@BR-GATE-09'] }, async ({ request }) => {
    const res = await post(request, staffAuth(), 'Lookup', { theaterId });
    expect(res.status).toBe(400);
  });

  test('theater staff asking for another theater are 403', { tag: ['@BR-STAFF-05'] }, async ({ request }) => {
    const res = await post(request, staffAuth(), 'Lookup', { invoiceCode: foreignBuy.invoiceCode, theaterId: foreignTheaterId });
    expect(res.status).toBe(403);
  });

  test('a customer token is 403 and no token is 401', { tag: ['@BR-STAFF-06'] }, async ({ request }) => {
    expect((await post(request, customerAuth(), 'Lookup', { invoiceCode: buy.invoiceCode, theaterId })).status).toBe(403);
    const anonymous = await request.post(`${API_URL}/api/Cinema/Lookup`, { data: { invoiceCode: buy.invoiceCode, theaterId } });
    expect(anonymous.status()).toBe(401);
  });

  test('the masked phone in the API answer never contains the full number', async ({ request }) => {
    const res = await post<{ maskedPhone: string }[]>(request, staffAuth(), 'Lookup', { invoiceCode: buy.invoiceCode, theaterId });
    expect(res.status).toBe(200);
    expect(res.body[0].maskedPhone).not.toBe(customerPhone);
    expect(res.body[0].maskedPhone.length).toBe(customerPhone.length);
  });
});
