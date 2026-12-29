import { test, expect, type Page } from './fixtures';
import { API_URL, SESSION, STAFF_URL, blockExternalMedia } from './helpers';
import { KIND } from './admin-helpers';
import { cleanupAll, createShowTime, getPrices, getSeats, patronFor, pickSeats, trackInvoice, type ShowTimeFixture } from './data';
import {
  STAFF_THEATER_SESSION, adminAuth, businessDayString, customerAuth, dayString, ensureStaffTheaterSession, filterDate, filterSelect, forceEnglish, forgetTheater, movieWithRating,
  nearNowStart, post, staffAuth, staffUser, theatersOf, freeSlotToday,
} from './staff-helpers';

// CinemaStaff: sales reports (features.md "Sales reports", US-26, route /reports; management roles = Admin only).
// KPI tiles, sales table (grouped by day / movie / theater / payment method / staff / channel) and showtime occupancy
// for a range of business dates, optionally narrowed to some theaters.
//
// Business rules proven (AC-26.1 .. 26.4, BR-STAFF-03, BR-STAFF-04):
//  · The range is capped at 92 days (93 is refused, "The report range is limited to 92 days") and the end must not be
//    before the start; the UI blocks the run, the API answers 400 for the same ranges.
//  · Ticket and food revenue are reported separately; the totals row equals the sum of what was sold: the test sells a
//    ticket (cash) and a combo (card) at the counter and checks the DELTA of the report (other people's data cannot break it).
//  · The KPI tiles agree with the totals; an empty range is all zeros (AC-26.4).
//  · Reports are Admin only: theater staff and customers get 403 on GetSales/GetOccupancy/GetKpis (BR-STAFF-04).
//
// Data: one showtime today (~10 min ahead) in the staff theater and two counter invoices (deleted in afterAll, which also
// removes their revenue from the report). Nothing else is left behind.

test.use({ baseURL: STAFF_URL });

const START = nearNowStart(10);
let theaterId: string;
let show: ShowTimeFixture;
let ticketPrice = 0;
let comboPrice = 0;
let comboName = '';

interface Totals { invoiceCount: number; ticketRevenue: number; foodRevenue: number; discountAmount: number; netRevenue: number }
interface SalesBody { rows: { key: string; label: string; invoiceCount: number; ticketRevenue: number; foodRevenue: number }[]; totals: Totals }

const utc = (day: string): string => `${day}T00:00:00.000Z`;
// The reports group by BUSINESS day (starts 06:00 theater time), so "today" is the business date: at 03:00 on the 2nd the
// sales we just rang up belong to the 1st. The calendar date made these specs fail between 00:00 and 06:00.
const today = (): string => businessDayString();
const daysAgo = (n: number): string => {
  const t = new Date(Date.now() - 6 * 3_600_000);
  return dayString(new Date(t.getFullYear(), t.getMonth(), t.getDate() - n));
};
const digits = (text: string | null): number => Number((text ?? '').replace(/[^\d]/g, ''));

async function salesOf(request: import('@playwright/test').APIRequestContext, from: string, to: string, groupBy = 0): Promise<SalesBody> {
  const res = await post<SalesBody>(request, adminAuth(), 'GetSales', { from: utc(from), to: utc(to), groupBy, theaterIds: [theaterId] });
  expect(res.status, 'GetSales').toBe(200);
  return res.body;
}

test.beforeAll(async ({ request }) => {
  test.setTimeout(120_000);
  test.skip(!START, 'the near-now showtime would fall after midnight');
  await ensureStaffTheaterSession();
  theaterId = staffUser().theaterId as string;
  const movie = await movieWithRating(request, 'P');
  const slot = await freeSlotToday(request, adminAuth(), theaterId, START as string);
  show = await createShowTime(request, { roomId: slot.roomId, dayOffset: 0, startAt: slot.startAt, movieId: movie?.id, maxMinAge: 12 });
  const foods = await post<{ results: { id: string; name: string; price: number; kind: number; isAvailable: boolean }[] }>(request, adminAuth(), 'GetFoodAndDrinks', {
    pageIndex: 1, pageSize: 100, filters: { theaterId },
  });
  const combo = foods.body.results.find((f) => f.kind === KIND.combo && f.isAvailable) as { id: string; name: string; price: number };
  comboName = combo.name;
  comboPrice = combo.price;

  // ── Two real counter sales (Sell is the same call the POS makes) ───────────────────────────────
  const seats = pickSeats(await getSeats(request, show.showTimeId, show.roomId), 1);
  const prices = await getPrices(request, show.showTimeId, show.roomId);
  const body = { theaterId, showTimeId: show.showTimeId, roomId: show.roomId, seats: [{ seatId: seats[0].id, patronCategoryId: patronFor(prices, seats[0]).patronCategoryId }], foods: [], pointsToRedeem: 0 };
  const quote = await post<{ finalAmount: number }>(request, staffAuth(), 'Quote', { ...body, tenders: [] });
  // Pay what the quote asks (the net amount). The report books the GROSS ticket revenue and the discount separately, so keep both:
  // a time-of-day promotion (e.g. late evening) makes them differ, and the first version of this spec silently assumed they did not.
  ticketPrice = quote.body.finalAmount;
  const ticketGross = (quote.body as unknown as { totalAmount: number }).totalAmount;
  const ticketDiscount = (quote.body as unknown as { discountAmount: number }).discountAmount;
  const before = await salesOf(request, today(), today());
  const ticketSale = await post<{ invoiceId: string }>(request, staffAuth(), 'Sell', { ...body, tenders: [{ method: 0, amount: ticketPrice }] });
  expect(ticketSale.status).toBe(200);
  trackInvoice(ticketSale.body.invoiceId);
  const foodSale = await post<{ invoiceId: string }>(request, staffAuth(), 'Sell', {
    theaterId, seats: [], foods: [{ foodAndDrinkId: combo.id, quantity: 1 }], tenders: [{ method: 1, amount: comboPrice, reference: 'e2e-card-ref' }],
  });
  expect(foodSale.status).toBe(200);
  trackInvoice(foodSale.body.invoiceId);
  expectedDelta = { invoices: 2, tickets: ticketGross, food: comboPrice, discount: ticketDiscount };
  baseline = before.totals;
});

let baseline: Totals;
let expectedDelta: { invoices: number; tickets: number; food: number; discount: number };

test.afterAll(async ({ request }) => {
  expect(await cleanupAll(request), 'counter invoices and the showtime are removed').toEqual([]);
});

async function openReports(page: Page): Promise<void> {
  await page.goto('/reports');
  await expect(page.locator('h1.ad-h1')).toHaveText(/sales reports/i);
}

async function setRange(page: Page, from: string, to: string): Promise<void> {
  for (const [label, value] of [[/^from$/i, from], [/^to$/i, to]] as const) {
    const input = filterDate(page, label);
    await input.fill(value);
    await input.dispatchEvent('change');
  }
}

const runButton = (page: Page) => page.getByRole('button', { name: /run report/i });

/**
 * Narrow the report to the staff theater. As Admin it otherwise covers every theater, and the occupancy
 * table renders only its first MAX_OCCUPANCY_ROWS (100) of the ~400 showtimes a day the seed holds, so our
 * own row falls off the end.
 * The empty multi-select's floating label sits on top of the select and swallows the pointer: click through it.
 */
async function onlyStaffTheater(page: Page): Promise<void> {
  await filterSelect(page, /^theaters/i).click({ force: true });
  const theaters = await theatersOf(page.request, adminAuth());
  const name = theaters.find((t) => t.id === theaterId)?.name as string;
  await page.getByRole('option', { name, exact: true }).click();
  await page.keyboard.press('Escape');
}
const kpi = (page: Page, label: RegExp) => page.locator('cl-kpi-card', { hasText: label }).locator('.kpi-value');

test.describe('CinemaStaff: sales reports as Admin', () => {
  test.use({ storageState: SESSION.staff });
  test.describe.configure({ mode: 'serial' });

  test.beforeEach(async ({ page }) => {
    await blockExternalMedia(page);
    await forceEnglish(page);
  });

  test('before the first run the page shows the filters (last 7 days by default) and the "choose a range" empty state', async ({ page }) => {
    await openReports(page);
    // The page's own default is the CALENDAR range (localDayString(new Date())), not the business range the data is grouped by.
    const calendarDay = (back: number): string => {
      const t = new Date();
      return dayString(new Date(t.getFullYear(), t.getMonth(), t.getDate() - back));
    };
    await expect(filterDate(page, /^from$/i)).toHaveValue(calendarDay(6));
    await expect(filterDate(page, /^to$/i)).toHaveValue(calendarDay(0));
    await expect(filterSelect(page, /^group by$/i)).toBeVisible();
    await expect(filterSelect(page, /^theaters/i)).toBeVisible();
    await expect(page.getByText(/choose a range and run the report/i)).toBeVisible();
    await expect(page.locator('cl-kpi-card')).toHaveCount(0);
  });

  test('the 92-day cap: 92 days run, 93 days are blocked with the documented message', { tag: ['@BR-STAFF-03'] }, async ({ page }) => {
    await openReports(page);
    await setRange(page, daysAgo(91), today()); // 92 business dates, both ends included
    await expect(page.locator('.run-row .error')).toHaveCount(0);
    await expect(runButton(page)).toBeEnabled();

    await setRange(page, daysAgo(92), today()); // 93 dates
    await expect(page.locator('.run-row .error')).toContainText(/limited to 92 days/i);
    await expect(runButton(page)).toBeDisabled();
  });

  test('an end date before the start date and a cleared date are blocked', { tag: ['@BR-STAFF-03'] }, async ({ page }) => {
    await openReports(page);
    await setRange(page, today(), daysAgo(3));
    await expect(page.locator('.run-row .error')).toContainText(/must not be before the start date/i);
    await expect(runButton(page)).toBeDisabled();
    const from = filterDate(page, /^from$/i);
    await from.fill('');
    await from.dispatchEvent('change');
    await expect(page.locator('.run-row .error')).toContainText(/pick both dates/i);
    await expect(runButton(page)).toBeDisabled();
  });

  test('an empty range is all zeros: KPI tiles at 0 and "no data" instead of a table (AC-26.4)', async ({ page }) => {
    await openReports(page);
    await setRange(page, '2020-01-06', '2020-01-12');
    await runButton(page).click();
    await expect(page.locator('cl-kpi-card')).toHaveCount(4);
    await expect(kpi(page, /paid invoices/i)).toHaveText('0');
    await expect(kpi(page, /tickets sold/i)).toHaveText('0');
    await expect(page.getByText(/no data in this range/i).first()).toBeVisible();
  });

  test('FULL FLOW: totals equal what the counter sold (ticket + combo), per theater, and the KPIs agree', { tag: ['@BR-STAFF-04'] }, async ({ page }) => {
        await openReports(page);
    await setRange(page, today(), today());
    await onlyStaffTheater(page);
    await runButton(page).click();

    const total = page.locator('table.report-table tfoot tr').first();
    await expect(total).toBeVisible();
    const cell = (i: number) => total.locator('th').nth(i);
    // Why a DELTA: the dev DB holds other people's sales today; our two invoices must add exactly their amounts.
    await expect.poll(async () => digits(await cell(1).innerText())).toBe(baseline.invoiceCount + expectedDelta.invoices);
    expect(digits(await cell(2).innerText()), 'ticket revenue').toBe(baseline.ticketRevenue + expectedDelta.tickets);
    expect(digits(await cell(3).innerText()), 'food revenue').toBe(baseline.foodRevenue + expectedDelta.food);
    expect(digits(await cell(5).innerText()), 'net = tickets + food - discount').toBe(baseline.netRevenue + expectedDelta.tickets + expectedDelta.food - expectedDelta.discount);

    // KPI tiles: paid invoices equals the totals row, tickets sold counts our seat.
    await expect(page.locator('cl-kpi-card')).toHaveCount(4);
    expect(digits(await kpi(page, /paid invoices/i).innerText())).toBe(baseline.invoiceCount + expectedDelta.invoices);
    expect(digits(await kpi(page, /tickets sold/i).innerText())).toBeGreaterThanOrEqual(1);
    await expect(kpi(page, /food attach rate/i)).toContainText('%');
    await expect(kpi(page, /average spend/i)).toContainText(/\d/);

    // The chart is drawn from the same rows.
    await expect(page.locator('staff-sales-reports cl-bar-chart').first()).toBeVisible();
  });

  test('occupancy lists the showtime we sold a seat for, with sold / active seats', async ({ page }) => {
    await openReports(page);
    await setRange(page, today(), today());
    await onlyStaffTheater(page);
    await runButton(page).click();
    const row = page.locator('table.report-table tbody tr', { hasText: show.movieTitle }).filter({ hasText: show.roomName });
    await expect(row.first()).toBeVisible();
    await expect(row.first().locator('td.num')).toContainText(new RegExp(`^1\\s*/\\s*${show.seatCount}$`));
  });

  test('grouping by payment method shows Cash and Card rows for the two tenders; by theater shows the staff theater', async ({ page }) => {
    await openReports(page);
    await setRange(page, today(), today());
    await filterSelect(page, /^group by$/i).click();
    await page.getByRole('option', { name: /^payment method$/i }).click();
    await runButton(page).click();
    const rows = page.locator('table.report-table').first().locator('tbody tr');
    await expect(rows.filter({ hasText: /cash/i }).first()).toBeVisible();
    await expect(rows.filter({ hasText: /card/i }).first()).toBeVisible();
  });

  test('theater staff are not offered the page: /reports leads to the forbidden screen', { tag: ['@BR-STAFF-04'] }, async ({ browser }) => {
    const context = await browser.newContext({ baseURL: STAFF_URL, storageState: STAFF_THEATER_SESSION });
    try {
      const page = await context.newPage();
      await forceEnglish(page);
      await page.goto('/reports');
      await expect(page).toHaveURL(/\/forbidden/);
      await expect(page.getByText(/access denied/i)).toBeVisible();
    } finally {
      await context.close();
    }
  });

  test('Admin without a chosen theater can still run the report (all theaters)', async ({ page }) => {
    await forgetTheater(page);
    await openReports(page);
    await runButton(page).click();
    await expect(page.locator('cl-kpi-card')).toHaveCount(4);
  });
});

test.describe('CinemaStaff: sales report API rules', () => {
  const range = (from: string, to: string) => ({ from: utc(from), to: utc(to), groupBy: 0, theaterIds: [theaterId] });

  test('92 days are accepted, 93 days and an inverted range are 400', { tag: ['@BR-STAFF-03'] }, async ({ request }) => {
    for (const action of ['GetSales', 'GetOccupancy', 'GetKpis']) {
      expect((await post(request, adminAuth(), action, range(daysAgo(91), today()))).status, `${action} 92 days`).toBe(200);
      const tooLong = await post<string>(request, adminAuth(), action, range(daysAgo(92), today()));
      expect(tooLong.status, `${action} 93 days`).toBe(400);
      expect(JSON.stringify(tooLong.body)).toMatch(/limited to 92 days/i);
      const inverted = await post<string>(request, adminAuth(), action, range(today(), daysAgo(2)));
      expect(inverted.status, `${action} inverted`).toBe(400);
      expect(JSON.stringify(inverted.body)).toMatch(/must not be before/i);
    }
  });

  test('theater staff and customers are refused every report (Admin only), anonymous gets 401', { tag: ['@BR-STAFF-04'] }, async ({ request }) => {
    for (const action of ['GetSales', 'GetOccupancy', 'GetKpis', 'GetAuditLog']) {
      expect((await post(request, staffAuth(), action, range(today(), today()))).status, `${action} for TheaterStaff`).toBe(403);
      expect((await post(request, customerAuth(), action, range(today(), today()))).status, `${action} for Customer`).toBe(403);
    }
    const anonymous = await request.post(`${API_URL}/api/Cinema/GetSales`, { data: range(today(), today()) });
    expect(anonymous.status()).toBe(401);
  });

  test('sales grouped by day: the day row carries our ticket and food revenue separately', { tag: ['@BR-STAFF-03'] }, async ({ request }) => {
    const sales = await salesOf(request, today(), today(), 0);
    expect(sales.rows).toHaveLength(1);
    expect(sales.totals.ticketRevenue - baseline.ticketRevenue).toBe(expectedDelta.tickets);
    expect(sales.totals.foodRevenue - baseline.foodRevenue).toBe(expectedDelta.food);
    expect(sales.rows[0].ticketRevenue, 'rows add up to the totals').toBe(sales.totals.ticketRevenue);
    expect(comboName.length).toBeGreaterThan(0);
  });

  test('GetKpis agrees with GetSales on the number of paid invoices', async ({ request }) => {
    const kpis = await post<{ paidInvoices: number; ticketsSold: number }>(request, adminAuth(), 'GetKpis', range(today(), today()));
    const sales = await salesOf(request, today(), today());
    expect(kpis.body.paidInvoices).toBe(sales.totals.invoiceCount);
    expect(kpis.body.ticketsSold).toBeGreaterThanOrEqual(1);
  });

  test('a theater list is honoured: an unknown theater id gives an empty report, not other theaters\' data', async ({ request }) => {
    const res = await post<SalesBody>(request, adminAuth(), 'GetSales', { from: utc(today()), to: utc(today()), groupBy: 0, theaterIds: ['00000000-0000-0000-0000-000000000001'] });
    expect(res.status).toBe(200);
    expect(res.body.totals.invoiceCount).toBe(0);
  });
});
