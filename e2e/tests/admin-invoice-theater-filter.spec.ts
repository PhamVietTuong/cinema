import { test, expect, type APIRequestContext } from './fixtures';
import { ADMIN, ADMIN_URL, CUSTOMER, SESSION, blockExternalMedia } from './helpers';
import { auth, call, callOk, cleanupAll, createBooking, createShowTime, type ShowTimeFixture } from './data';
import { VIEWPORTS, apiContext, expectListLayout, gridRow, mobileCard, selectOption } from './admin-helpers';

// Invoices (/invoices): which theater a sale belongs to. The admin list shows the theater of each invoice and can be
// filtered to one theater (`filters.theaterId` of `GetInvoices`); no filter lists every theater.
// Rules proved: an invoice carries the theater of its show time's room (Invoice.TheaterId); the theater filter returns
// only that theater's invoices and an unknown theater returns none; a non-admin is refused.
// Data: one showtime (tomorrow+2) and one invoice by khach01 created through the real booking API; both are removed
// in afterAll (`cleanupAll`). Nothing else is created.

test.use({ baseURL: ADMIN_URL, storageState: SESSION.admin });

let api: APIRequestContext; // data.ts needs a context whose baseURL is the API
let st: ShowTimeFixture;
let invoice: { id: string; code: string };

async function adminList(filters: Record<string, string>): Promise<{ results: any[]; totalCount: number }> {
  return callOk(api, 'POST', '/api/Cinema/GetInvoices', {
    headers: await auth(api, ADMIN),
    data: { pageIndex: 1, pageSize: 100, filters },
  });
}

test.describe('CinemaAdmin: invoice theater filter', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeAll(async () => {
    api = await apiContext();
    st = await createShowTime(api, { dayOffset: 2 });
    const res = await createBooking(api, { showTimeId: st.showTimeId, roomId: st.roomId, seatCount: 1 });
    expect(res.status(), await res.text()).toBe(200);
    const body = await res.json();
    invoice = { id: body.invoiceId as string, code: body.invoiceCode as string };
  });

  test.afterAll(async () => {
    expect(await cleanupAll(api)).toEqual([]);
    await api.dispose();
  });

  test.beforeEach(async ({ page }) => {
    await blockExternalMedia(page);
    await page.goto('/invoices');
    await expect(page.locator('.ad-page-header h1')).toBeVisible({ timeout: 20_000 });
  });

  test('the API returns the theater of the invoice and filters by it', async () => {
    const all = await adminList({});
    const mine = all.results.find((r) => r.code === invoice.code);
    expect(mine, 'the new invoice is on the unfiltered first page').toBeTruthy();
    expect(mine.theaterId, 'the invoice carries its show time\'s theater').toBe(st.theaterId);
    expect(mine.theaterName).toBe(st.theaterName);

    // Filtered to that theater: ours is there and nothing from another theater is.
    const filtered = await adminList({ theaterId: st.theaterId });
    expect(filtered.results.map((r) => r.code)).toContain(invoice.code);
    for (const r of filtered.results) {
      expect(r.theaterId, `invoice ${r.code} belongs to the filtered theater`).toBe(st.theaterId);
    }
    expect(filtered.totalCount).toBeLessThanOrEqual(all.totalCount);
  });

  test('an unknown theater returns no invoices (unhappy path)', async () => {
    const none = await adminList({ theaterId: '00000000-0000-4000-8000-000000000001' });
    expect(none.totalCount).toBe(0);
    expect(none.results).toEqual([]);
  });

  test('the list shows the theater column and the dropdown narrows it', async ({ page }) => {
    // The new invoice is on the first page (newest first) with its theater name.
    await expect(gridRow(page, invoice.code)).toHaveCount(1);
    await expect(gridRow(page, invoice.code)).toContainText(st.theaterName);

    // Pick this theater in the filter: the request carries theaterId and our row stays.
    const filter = page.locator('.ad-filter-card');
    const mine = page.waitForResponse((r) => r.url().includes('/api/Cinema/GetInvoices'));
    await selectOption(page, filter, 'theaterId', st.theaterName);
    expect((await mine).request().postDataJSON().filters.theaterId).toBe(st.theaterId);
    await expect(gridRow(page, invoice.code)).toHaveCount(1);

    // Pick another theater (when the dev DB has more than one): our row must disappear.
    await filter.locator('mat-select[formcontrolname="theaterId"]').click();
    const options = page.locator('.mat-mdc-select-panel mat-option');
    const count = await options.count();
    await page.keyboard.press('Escape');
    test.skip(count < 3, 'needs a second theater in the dev database');
    const other = page.waitForResponse((r) => r.url().includes('/api/Cinema/GetInvoices'));
    const names = (await options.allTextContents()).map((t) => t.trim());
    const otherIndex = names.findIndex((n, i) => i > 0 && n !== st.theaterName);
    await selectOption(page, filter, 'theaterId', otherIndex);
    expect((await other).request().postDataJSON().filters.theaterId).not.toBe(st.theaterId);
    await expect(gridRow(page, invoice.code)).toHaveCount(0);

    // Back to "All theaters" (option 0) lists it again.
    await selectOption(page, filter, 'theaterId', 0);
    await expect(gridRow(page, invoice.code)).toHaveCount(1);
  });

  test('a non-admin token is refused when filtering by theater', async () => {
    const res = await call(api, 'POST', '/api/Cinema/GetInvoices', {
      headers: await auth(api, CUSTOMER),
      data: { pageIndex: 1, pageSize: 5, filters: { theaterId: st.theaterId } },
    });
    expect(res.status()).toBe(403);
  });

  for (const vp of VIEWPORTS) {
    test(`responsive ${vp.name}`, async ({ page }) => {
      await expectListLayout(page, '/invoices', vp);
      if (vp.width <= 768) {
        await expect(mobileCard(page, invoice.code)).toContainText(st.theaterName);
      }
    });
  }
});
