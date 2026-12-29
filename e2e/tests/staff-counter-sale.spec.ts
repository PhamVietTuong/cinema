import { test, expect, type Page } from './fixtures';
import { API_URL, SESSION, STAFF_URL, blockExternalMedia } from './helpers';
import {
  cleanupAll, createShowTime, getPrices, getSeats, patronFor, pickSeats, seatLabel, trackInvoice, type Seat, type ShowTimeFixture,
} from './data';
import {
  STAFF_THEATER_SESSION, adminAuth, createForeignShowTime, customerAuth, ensureStaffTheaterSession, forceEnglish, forgetTheater, movieWithRating,
  nearNowStart, post, presetTheater, staffAuth, staffUser, userFromSession, freeSlotToday,
} from './staff-helpers';

// CinemaStaff: counter sale / POS (features.md "Counter sale (POS)", US-14 and US-15, route /pos).
// A walk-in customer buys at the box office: the cashier picks today's showtime and seats, a patron category per seat,
// food and combos, optionally attaches a member, takes cash / card / QR tenders and prints the tickets.
//
// Business rules proven (user-stories AC-14.x / AC-15.x, roles-permissions):
//  · The server QUOTE drives every total; the sale creates a PAID counter invoice with its tenders (AC-14.1, BR-POS-01).
//  · Cash overpayment returns change, a shortfall is rejected and saves nothing (AC-14.3, BR-POS-02); card/QR need a
//    reference and cannot exceed the amount due (UI warnings).
//  · A seat that is sold or blocked is refused, on the counter path too (AC-14.5, BR-POS-03); a sold seat is gone from the
//    seat map that online customers see (GetSeats status Occupied) and from the POS map itself.
//  · A counter ticket is a real ticket: its QR is admitted at the gate (cross-flow with staff-gate-scan).
//  · Price override is Approvers (Admin) only: the override button is not rendered for theater staff, the API says 403 (AC-14.7).
//  · Redeeming points needs an attached member (AC-15.3); an unknown phone is "no customer" (AC-15.2).
//
// Not covered: food stock decrement (BR-POS-05). This build tracks no stock (every FoodAndDrink has TrackInventory=false and
// there is no inventory endpoint), so there is nothing to decrement; the rule is listed as a Gap in coverage/staff.md.
//
// Data: 2 showtimes (staff theater today ~10 min ahead, another theater for the scoping rule); sales made through the UI
// and the API are counter invoices that `cleanupAll` deletes (via trackInvoice). Audit rows (price override) remain.

test.use({ baseURL: STAFF_URL });

const START = nearNowStart(10);
let theaterId: string;
let show: ShowTimeFixture;
let foreign: ShowTimeFixture;
let customerPhone: string;
/** Seats already used by earlier tests, so each test takes fresh ones. */
const taken = new Set<string>();
let seatsOfShow: Seat[];
let sellable: { seatId: string; patronCategoryId: string }[] = [];
/** QR of a ticket FULL FLOW sold, read by the gate test that follows it in this serial describe. */
let soldQr = '';

const digits = (text: string | null): number => Number((text ?? '').replace(/[^\d]/g, ''));

test.beforeAll(async ({ request }) => {
  test.setTimeout(120_000);
  test.skip(!START, 'the near-now showtime would fall after midnight');
  await ensureStaffTheaterSession();
  theaterId = staffUser().theaterId as string;
  customerPhone = userFromSession(SESSION.user).phone ?? '';
  const movie = await movieWithRating(request, 'P');
  const slot = await freeSlotToday(request, adminAuth(), theaterId, START as string);
  show = await createShowTime(request, { roomId: slot.roomId, dayOffset: 0, startAt: slot.startAt, movieId: movie?.id, maxMinAge: 12 });
  foreign = await createForeignShowTime(request, theaterId, slot.startAt);
  seatsOfShow = await getSeats(request, show.showTimeId, show.roomId);
  const prices = await getPrices(request, show.showTimeId, show.roomId);
  sellable = seatsOfShow.map((s) => ({ seatId: s.id, patronCategoryId: patronFor(prices, s).patronCategoryId }));
});

test.afterAll(async ({ request }) => {
  expect(await cleanupAll(request), 'counter invoices and showtimes are removed').toEqual([]);
});

/** `count` fresh adjacent standard seats of the near-now showtime. */
function freshSeats(count: number): Seat[] {
  const picked = pickSeats(seatsOfShow, count, taken);
  picked.forEach((s) => taken.add(s.id));
  return picked;
}

const item = (seat: Seat) => sellable.find((s) => s.seatId === seat.id) as { seatId: string; patronCategoryId: string };

/** The request the counter sends, for API-level cases. */
function saleBody(seats: Seat[], extra: Record<string, unknown> = {}): Record<string, unknown> {
  return { theaterId, showTimeId: show.showTimeId, roomId: show.roomId, seats: seats.map(item), foods: [], pointsToRedeem: 0, tenders: [], ...extra };
}

async function openPos(page: Page): Promise<void> {
  await page.goto('/pos');
  await expect(page.locator('h1.ad-h1')).toHaveText(/counter sale/i);
}

async function chooseShowtime(page: Page): Promise<void> {
  // Room + title alone is not unique: the seeded catalog can run the same film in the same room twice a day,
  // and .first() would then open someone else's seat map. The start time (rendered HH:mm) pins ours.
  const at = show.startTime.slice(11, 16);
  await page.locator('.pos-showtime', { hasText: show.roomName }).filter({ hasText: show.movieTitle }).filter({ hasText: at }).first().click();
  await expect(page.locator('cl-seat-map')).toBeVisible();
}

// By accessible name, not by text: the template renders the label padded (` A1 `), so an anchored
// /^A1$/ against textContent never matches. getByRole normalises the name, and it is what a screen
// reader and a keyboard user go by, so the locator breaks only if the seat really stops being "A1".
const seatCell = (page: Page, label: string) =>
  page.locator('cl-seat-map').getByRole('button', { name: label, exact: true });
const totalOf = (page: Page) => page.locator('staff-counter-summary .cl-pb__row--total .cl-pb__amount');

/** The order total once two reads a beat apart agree: the quote is server-side and lands per seat. */
async function settledTotal(page: Page): Promise<number> {
  let last = -1;
  await expect
    .poll(async () => {
      const now = digits(await totalOf(page).innerText());
      const stable = now > 0 && now === last;
      last = now;
      return stable;
    }, { intervals: [400, 400, 400, 400, 400, 400, 400, 400] })
    .toBe(true);
  return last;
}

test.describe('CinemaStaff: counter sale as theater staff', () => {
  test.use({ storageState: STAFF_THEATER_SESSION });
  test.describe.configure({ mode: 'serial' });

  test.beforeEach(async ({ page }) => {
    await blockExternalMedia(page);
    await forceEnglish(page);
  });

  test('the counter opens with today\'s showtimes, the food groups, member and payment panels', async ({ page }) => {
    await openPos(page);
    await expect(page.getByRole('heading', { name: /today's showtimes/i })).toBeVisible();
    await expect(page.locator('.pos-showtime', { hasText: show.movieTitle }).first()).toBeVisible();
    await expect(page.locator('.pos-showtime', { hasText: /food & drink only/i })).toBeVisible();
    await expect(page.locator('.pos-food-group').first()).toBeVisible(); // food / drinks / combos columns
    await expect(page.locator('.pos-food-group--combo .pos-badge').first()).toBeVisible();
    await expect(page.getByRole('heading', { name: /^member$/i })).toBeVisible();
    await expect(page.getByRole('heading', { name: /^payment$/i })).toBeVisible();
    // Nothing picked: nothing to quote and the sale cannot be completed.
    await expect(page.getByText(/pick seats or food to start/i)).toBeVisible();
    await expect(page.getByRole('button', { name: /complete sale/i })).toBeDisabled();
    await expect(page.getByRole('button', { name: /\+ cash/i })).toBeDisabled();
  });

  test('picking a seat shows the ticket row with its patron category and the server quote', { tag: ['@BR-POS-01'] }, async ({ page, request }) => {
    const [seat] = freshSeats(1);
    await openPos(page);
    await chooseShowtime(page);
    await expect(seatCell(page, seatLabel(seat))).toHaveClass(/available/);
    await seatCell(page, seatLabel(seat)).click();
    const row = page.locator('table.pos-tickets tbody tr');
    await expect(row).toHaveCount(1);
    await expect(row).toContainText(seatLabel(seat));
    await expect(row.locator('mat-select')).toBeVisible(); // patron category per seat
    const price = digits(await row.locator('td.num').innerText());
    expect(price, 'the list price comes from the showtime price table').toBeGreaterThan(0);
    await expect.poll(async () => digits(await totalOf(page).innerText())).toBeGreaterThan(0);
    const total = digits(await totalOf(page).innerText());
    expect(total, 'the quoted total never exceeds the list price (promotions may lower it)').toBeLessThanOrEqual(price);
    // The UI total equals the server's own quote for the same cart: ask for the category the row shows (name and list price).
    const shown = await row.locator('mat-select').innerText();
    const chosen = (await getPrices(request, show.showTimeId, show.roomId)).find((p) => shown.includes(p.patronCategoryName) && p.price === price && p.isDouble === seat.isDouble);
    expect(chosen, `a price row for "${shown}" at ${price}`).toBeTruthy();
    // Clicking the seat again removes it; the total returns to the empty state.
    await seatCell(page, seatLabel(seat)).click();
    await expect(page.locator('table.pos-tickets')).toHaveCount(0);
    await expect(page.getByText(/pick seats or food to start/i)).toBeVisible();
    // Quote AFTER releasing the seat: while the screen holds it (advisory seat lock, BR-SEAT-01) the server rightly
    // refuses a quote for the same seat from another connection (400 'being held by another user'). The release is
    // sent over SignalR, so poll until the hold is gone.
    const quoteBody = saleBody([seat], { seats: [{ seatId: seat.id, patronCategoryId: chosen!.patronCategoryId }] });
    await expect.poll(async () => (await post<{ finalAmount: number }>(request, staffAuth(), 'Quote', quoteBody)).status, { timeout: 10_000 }).toBe(200);
    const quote = await post<{ finalAmount: number }>(request, staffAuth(), 'Quote', quoteBody);
    expect(quote.body.finalAmount, 'the UI total equals the server quote for the same cart').toBe(total);
  });

  test('adding a combo adds its price to the total; the + / - buttons respect the quantity', async ({ page }) => {
    await openPos(page);
    await page.locator('.pos-showtime', { hasText: /food & drink only/i }).click();
    const combo = page.locator('.pos-food-group--combo .pos-food').first();
    const unit = digits(await combo.locator('.pos-food-price').innerText());
    await expect(combo.getByRole('button').first()).toBeDisabled(); // "-" at quantity 0
    await combo.getByRole('button').nth(1).click();
    await combo.getByRole('button').nth(1).click();
    await expect(combo.locator('.pos-qty > span')).toHaveText('2');
    await expect.poll(async () => digits(await totalOf(page).innerText())).toBe(unit * 2);
    await combo.getByRole('button').first().click();
    await expect.poll(async () => digits(await totalOf(page).innerText())).toBe(unit);
  });

  test('member lookup: an unknown phone is refused, the customer\'s phone attaches and detaches', { tag: ['@BR-POS-04'] }, async ({ page }) => {
    test.skip(!customerPhone, 'the customer account has no phone number');
    await openPos(page);
    const member = page.locator('staff-counter-summary');
    await member.getByLabel(/phone number/i).fill('0999999999');
    await member.getByRole('button', { name: /^find$/i }).click();
    await expect(member.locator('.pos-warn')).toContainText(/no (member|customer)/i);

    await member.getByLabel(/phone number/i).fill(customerPhone);
    await member.getByRole('button', { name: /^find$/i }).click();
    await expect(member.locator('.pos-member')).toContainText(customerPhone);
    await expect(member.locator('.pos-member')).toContainText(/points/i);
    await member.getByRole('button', { name: /remove member/i }).click();
    await expect(member.getByText(/walk-in sale, no points/i)).toBeVisible();
  });

  test('tenders: a partial cash line leaves "still to collect"; card needs a reference; card cannot exceed the due', { tag: ['@BR-POS-02'] }, async ({ page }) => {
    await openPos(page);
    await page.locator('.pos-showtime', { hasText: /food & drink only/i }).click();
    const combo = page.locator('.pos-food-group--combo .pos-food').first();
    await combo.getByRole('button').nth(1).click();
    await expect.poll(async () => digits(await totalOf(page).innerText())).toBeGreaterThan(0);
    const due = digits(await totalOf(page).innerText());
    const complete = page.getByRole('button', { name: /complete sale/i });

    await page.getByRole('button', { name: /\+ cash/i }).click();
    const amount = page.locator('.pos-tender').first().locator('input.pos-amount-input');
    await amount.fill(String(due - 1000));
    await expect(page.locator('.pos-bigline')).toContainText(/still to collect/i);
    await expect(complete, 'a cash shortfall cannot be completed').toBeDisabled();

    await amount.fill(String(due + 5000));
    await expect(page.locator('.pos-bigline')).toContainText(/change to give back/i);
    await expect(complete).toBeEnabled();

    // Replace the cash line by a card line without a reference: warned and blocked.
    await page.locator('.pos-tender').first().getByRole('button', { name: /remove/i }).click();
    await page.getByRole('button', { name: /\+ card/i }).click();
    await expect(page.getByText(/enter the terminal or qr reference/i)).toBeVisible();
    await expect(complete).toBeDisabled();
    await page.locator('.pos-tender-ref input').fill('e2e-ref');
    await expect(complete).toBeEnabled();
    await page.locator('.pos-tender').first().locator('input.pos-amount-input').fill(String(due + 1000));
    await expect(page.getByText(/card and qr payments cannot exceed/i)).toBeVisible();
    await expect(complete, 'card cannot be over-tendered (no change in the card)').toBeDisabled();
  });

  test('a FOOD-ONLY sale by QR wallet completes: receipt has the code and no ticket cards', { tag: ['@BR-POS-01'] }, async ({ page }) => {
    await openPos(page);
    await page.locator('.pos-showtime', { hasText: /food & drink only/i }).click();
    await page.locator('.pos-food-group--combo .pos-food').first().getByRole('button').nth(1).click();
    await expect.poll(async () => digits(await totalOf(page).innerText())).toBeGreaterThan(0);
    await page.getByRole('button', { name: /\+ qr wallet/i }).click();
    await page.locator('.pos-tender-ref input').fill('e2e-qr-ref');
    const sold = page.waitForResponse((r) => r.url().includes('/api/Cinema/Sell') && r.request().method() === 'POST');
    await page.getByRole('button', { name: /complete sale/i }).click();
    const body = await (await sold).json();
    trackInvoice(body.invoiceId);
    await expect(page.locator('.pos-receipt-code')).toHaveText(body.invoiceCode);
    await expect(page.locator('cl-ticket-card')).toHaveCount(0);
    await page.getByRole('button', { name: /new sale/i }).click();
    await expect(page.getByRole('button', { name: /complete sale/i })).toBeVisible();
  });

  test('FULL FLOW: two seats, cash with change -> receipt with a ticket card per seat -> seats gone for online customers', { tag: ['@BR-POS-01'] }, async ({ page, request }) => {
    const seats = freshSeats(2);
    await openPos(page);
    await chooseShowtime(page);
    for (const seat of seats) {
      await seatCell(page, seatLabel(seat)).click();
    }
    await expect(page.locator('table.pos-tickets tbody tr')).toHaveCount(2);
    // Settled, not merely non-zero: each seat is priced by its own server quote, so a total read right after
    // the rows appear can still be one seat's worth, and the cash tender below would then fall short.
    const due = await settledTotal(page);

    await page.getByRole('button', { name: /\+ cash/i }).click();
    await page.locator('.pos-tender').first().locator('input.pos-amount-input').fill(String(due + 10_000));
    await expect(page.locator('.pos-bigline')).toContainText(/change to give back/i);

    // ── Complete the sale ────────────────────────────────────────────────────────────────
    const sold = page.waitForResponse((r) => r.url().includes('/api/Cinema/Sell') && r.request().method() === 'POST');
    await page.getByRole('button', { name: /complete sale/i }).click();
    const response = await sold;
    expect(response.status()).toBe(200);
    const sale = await response.json();
    trackInvoice(sale.invoiceId);
    expect(sale.finalAmount, 'the invoice amount is the quoted total').toBe(due);
    expect(sale.changeDue, 'cash overpayment is handed back').toBe(10_000);
    expect(sale.tickets).toHaveLength(2);

    // ── Receipt ──────────────────────────────────────────────────────────────────────────
    await expect(page.locator('.pos-receipt-code')).toHaveText(sale.invoiceCode);
    await expect(page.locator('.pos-receipt-change')).toContainText(/10[.,]000/);
    await expect(page.locator('cl-ticket-card')).toHaveCount(2);
    for (const seat of seats) {
      await expect(page.locator('cl-ticket-card', { hasText: seatLabel(seat) })).toContainText(show.movieTitle);
    }
    await expect(page.getByRole('button', { name: /print/i })).toBeVisible();

    // ── The seat is gone for the next person (what the CinemaUser seat map reads) ───────
    const after = await getSeats(request, show.showTimeId, show.roomId);
    for (const seat of seats) {
      expect(after.find((s) => s.id === seat.id)?.status, `${seatLabel(seat)} must be Occupied online`).toBe(2);
    }
    // ...and on the counter's own seat map.
    await page.getByRole('button', { name: /new sale/i }).click();
    await chooseShowtime(page);
    await expect(seatCell(page, seatLabel(seats[0]))).toHaveClass(/occupied/);
    await seatCell(page, seatLabel(seats[0])).click();
    await expect(page.locator('table.pos-tickets')).toHaveCount(0);

    soldQr = sale.tickets[0].qrCode;
  });

  // Its own test, not the tail of FULL FLOW: the gate admits only inside the 30-minute window before the
  // start (ScanOutcome.TooEarly). When the seeded schedule books every room near now, freeSlotToday has to
  // place our showtime further out, and this skips with the reason instead of failing the whole sale flow.
  test('a counter ticket is a real ticket: the gate admits it, once', { tag: ['@BR-POS-03'] }, async ({ request }) => {
    const minutesOut = Math.round((new Date(show.startTime).getTime() - Date.now()) / 60_000);
    test.skip(minutesOut > 30, `the showtime starts in ${minutesOut} min, past the gate's 30-minute admit window`);
    expect(soldQr, 'FULL FLOW sold a ticket').toBeTruthy();
    const scan = await post<{ outcome: number }>(request, staffAuth(), 'Scan', { code: soldQr, theaterId });
    expect(scan.body.outcome, 'Admitted').toBe(0);
    const again = await post<{ outcome: number }>(request, staffAuth(), 'Scan', { code: soldQr, theaterId });
    expect(again.body.outcome, 'AlreadyUsed').toBe(3);
  });

  test('theater staff never see the price-override control (Approvers only)', { tag: ['@BR-STAFF-07'] }, async ({ page }) => {
    const [seat] = freshSeats(1);
    await openPos(page);
    await chooseShowtime(page);
    await seatCell(page, seatLabel(seat)).click();
    await expect(page.locator('table.pos-tickets tbody tr')).toHaveCount(1);
    await expect(page.locator('table.pos-tickets mat-icon', { hasText: 'price_change' })).toHaveCount(0);
    await seatCell(page, seatLabel(seat)).click(); // release the seat lock
  });
});

test.describe('CinemaStaff: counter sale as Admin', () => {
  test.use({ storageState: SESSION.staff });

  test.beforeEach(async ({ page }) => {
    await blockExternalMedia(page);
    await forceEnglish(page);
  });

  test('without a chosen theater the counter asks for one', async ({ page }) => {
    await forgetTheater(page);
    await page.goto('/pos');
    await expect(page.getByText(/pick a theater|choose a theater/i).first()).toBeVisible();
    await expect(page.locator('.pos-showtime')).toHaveCount(0);
  });

  test('an Admin DOES get the price-override control on a ticket row', { tag: ['@BR-STAFF-07'] }, async ({ page }) => {
    const [seat] = freshSeats(1);
    await presetTheater(page, theaterId);
    await openPos(page);
    await chooseShowtime(page);
    await seatCell(page, seatLabel(seat)).click();
    await expect(page.locator('table.pos-tickets mat-icon', { hasText: 'price_change' })).toBeVisible();
    await seatCell(page, seatLabel(seat)).click();
  });
});

test.describe('CinemaStaff: counter sale API rules (Quote / Sell)', () => {
  test('Quote is side-effect free: the seats stay free after pricing them', { tag: ['@BR-POS-01'] }, async ({ request }) => {
    const seats = freshSeats(1);
    const quote = await post<{ finalAmount: number }>(request, staffAuth(), 'Quote', saleBody(seats));
    expect(quote.status).toBe(200);
    expect((await getSeats(request, show.showTimeId, show.roomId)).find((s) => s.id === seats[0].id)?.status).toBe(0);
  });

  test('a cash shortfall is rejected (400) and nothing is saved', { tag: ['@BR-POS-02'] }, async ({ request }) => {
    const seats = freshSeats(1);
    const quote = await post<{ finalAmount: number }>(request, staffAuth(), 'Quote', saleBody(seats));
    const short = await post(request, staffAuth(), 'Sell', saleBody(seats, { tenders: [{ method: 0, amount: quote.body.finalAmount - 1000 }] }));
    expect(short.status).toBe(400);
    expect((await getSeats(request, show.showTimeId, show.roomId)).find((s) => s.id === seats[0].id)?.status, 'the seat is still free').toBe(0);
  });

  test('a sale with an empty cart, seats without a showtime, or the same seat twice is rejected (400)', async ({ request }) => {
    const empty = await post(request, staffAuth(), 'Sell', { theaterId, seats: [], foods: [], tenders: [{ method: 0, amount: 1000 }] });
    expect(empty.status).toBe(400);
    const [seat] = freshSeats(1);
    const noShow = await post(request, staffAuth(), 'Sell', { theaterId, seats: [item(seat)], foods: [], tenders: [{ method: 0, amount: 100000 }] });
    expect(noShow.status).toBe(400);
    const twice = await post(request, staffAuth(), 'Sell', saleBody([seat], { seats: [item(seat), item(seat)], tenders: [{ method: 0, amount: 500000 }] }));
    expect(twice.status).toBe(400);
  });

  test('a seat that is already sold cannot be sold again (400)', { tag: ['@BR-POS-03'] }, async ({ request }) => {
    const seats = freshSeats(1);
    const quote = await post<{ finalAmount: number }>(request, staffAuth(), 'Quote', saleBody(seats));
    const first = await post<{ invoiceId: string }>(request, staffAuth(), 'Sell', saleBody(seats, { tenders: [{ method: 0, amount: quote.body.finalAmount }] }));
    expect(first.status).toBe(200);
    trackInvoice(first.body.invoiceId);
    const second = await post(request, staffAuth(), 'Sell', saleBody(seats, { tenders: [{ method: 0, amount: quote.body.finalAmount }] }));
    expect(second.status).toBe(400);
  });

  test('a BLOCKED seat cannot be sold on the counter, and selling works again after the unblock', { tag: ['@BR-POS-03', '@BR-STAFF-01'] }, async ({ request }) => {
    const seats = freshSeats(1);
    const admin = adminAuth();
    const reported = await post<{ id: string }>(request, admin, 'ReportIncident', { theaterId, category: 1, severity: 1, title: 'e2e-incident-pos-block', roomId: show.roomId, seatId: seats[0].id });
    const blocked = await post(request, admin, 'BlockSeat', { theaterId, seatId: seats[0].id, incidentId: reported.body.id });
    expect(blocked.status).toBe(200);
    try {
      const quote = await post(request, staffAuth(), 'Sell', saleBody(seats, { tenders: [{ method: 0, amount: 500000 }] }));
      expect(quote.status, 'a blocked seat is out of sale').toBe(400);
    } finally {
      const released = await post(request, admin, 'ResolveIncident', { incidentId: reported.body.id, resolutionNote: 'e2e', unblock: true });
      expect(released.status).toBe(200);
    }
    const ok = await post<{ invoiceId: string }>(request, staffAuth(), 'Sell', saleBody(seats, { tenders: [{ method: 0, amount: 500000 }] }));
    expect(ok.status, 'after the unblock the seat sells').toBe(200);
    trackInvoice(ok.body.invoiceId);
  });

  test('a price override is Approvers only: theater staff get 403 and nothing is saved; an Admin may only LOWER the price', { tag: ['@BR-STAFF-07'] }, async ({ request }) => {
    const seats = freshSeats(2);
    // The list price is the total BEFORE any promotion: an automatic program (late evening, for one) can lower finalAmount by more than the
    // 50,000 added below, and an override up to the list price is allowed.
    const quote = await post<{ totalAmount: number; finalAmount: number }>(request, staffAuth(), 'Quote', saleBody([seats[0]]));
    const cheaper = { ...item(seats[0]), overrideUnitPrice: 1000 };
    const staffTry = await post(request, staffAuth(), 'Sell', saleBody([seats[0]], { seats: [cheaper], tenders: [{ method: 0, amount: 500000 }] }));
    expect(staffTry.status).toBe(403);
    expect((await getSeats(request, show.showTimeId, show.roomId)).find((s) => s.id === seats[0].id)?.status).toBe(0);

    const higher = await post(request, adminAuth(), 'Sell', saleBody([seats[0]], { seats: [{ ...item(seats[0]), overrideUnitPrice: quote.body.totalAmount + 50000 }], tenders: [{ method: 0, amount: 900000 }] }));
    expect(higher.status, 'raising the price above the list is rejected').toBe(400);

    const adminSale = await post<{ invoiceId: string; finalAmount: number }>(request, adminAuth(), 'Sell', saleBody([seats[0]], { seats: [cheaper], tenders: [{ method: 0, amount: 1000 }] }));
    expect(adminSale.status).toBe(200);
    trackInvoice(adminSale.body.invoiceId);
    expect(adminSale.body.finalAmount, 'the override price is what is charged').toBe(1000);
  });

  test('redeeming points without an attached member is rejected (AC-15.3)', async ({ request }) => {
    const seats = freshSeats(1);
    const res = await post(request, staffAuth(), 'Sell', saleBody(seats, { pointsToRedeem: 10, tenders: [{ method: 0, amount: 500000 }] }));
    expect(res.status).toBe(400);
  });

  test('FindCustomer: the customer\'s phone is found, an unknown one is an error', { tag: ['@BR-POS-04'] }, async ({ request }) => {
    test.skip(!customerPhone, 'the customer account has no phone number');
    const found = await post<{ name: string; phone: string }>(request, staffAuth(), 'FindCustomer', { phone: customerPhone });
    expect(found.status).toBe(200);
    expect(found.body.phone).toBe(customerPhone);
    const missing = await post(request, staffAuth(), 'FindCustomer', { phone: '0999999999' });
    expect(missing.status, 'KeyNotFound is a 404').toBe(404);
  });

  test('theater staff cannot sell a showtime of another theater (403)', { tag: ['@BR-STAFF-05'] }, async ({ request }) => {
    const foreignSeats = pickSeats(await getSeats(request, foreign.showTimeId, foreign.roomId), 1);
    const prices = await getPrices(request, foreign.showTimeId, foreign.roomId);
    const res = await post(request, staffAuth(), 'Sell', {
      theaterId: foreign.theaterId, showTimeId: foreign.showTimeId, roomId: foreign.roomId,
      seats: [{ seatId: foreignSeats[0].id, patronCategoryId: patronFor(prices, foreignSeats[0]).patronCategoryId }], foods: [], tenders: [{ method: 0, amount: 500000 }],
    });
    expect(res.status).toBe(403);
    // Same answer when the staff member hides the foreign showtime under his own theater id: it is not his theater's showtime.
    const sneaky = await post(request, staffAuth(), 'Sell', {
      theaterId, showTimeId: foreign.showTimeId, roomId: foreign.roomId,
      seats: [{ seatId: foreignSeats[0].id, patronCategoryId: patronFor(prices, foreignSeats[0]).patronCategoryId }], foods: [], tenders: [{ method: 0, amount: 500000 }],
    });
    expect([400, 403]).toContain(sneaky.status);
    expect((await getSeats(request, foreign.showTimeId, foreign.roomId)).find((s) => s.id === foreignSeats[0].id)?.status, 'nothing sold').toBe(0);
  });

  test('a customer token is 403 on Quote, Sell, GetShowtimesToday and FindCustomer; anonymous is 401', { tag: ['@BR-STAFF-06'] }, async ({ request }) => {
    for (const action of ['Quote', 'Sell', 'GetShowtimesToday', 'FindCustomer']) {
      const res = await post(request, customerAuth(), action, saleBody(freshSeats(1)));
      expect(res.status, `${action} is for sellers only`).toBe(403);
    }
    const anonymous = await request.post(`${API_URL}/api/Cinema/Quote`, { data: saleBody([]) });
    expect(anonymous.status()).toBe(401);
  });

  test('GetShowtimesToday lists the near-now showtime for its own theater and refuses another one', { tag: ['@BR-STAFF-05'] }, async ({ request }) => {
    const own = await post<{ showTimeId: string }[]>(request, staffAuth(), 'GetShowtimesToday', { theaterId });
    expect(own.status).toBe(200);
    expect(own.body.map((s) => s.showTimeId)).toContain(show.showTimeId);
    expect(own.body.map((s) => s.showTimeId), 'another theater\'s showtime never leaks into this list').not.toContain(foreign.showTimeId);
    const other = await post(request, staffAuth(), 'GetShowtimesToday', { theaterId: foreign.theaterId });
    expect(other.status).toBe(403);
  });
});

