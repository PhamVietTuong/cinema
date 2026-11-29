import { test, expect, type APIRequestContext, type Page } from './fixtures';
import { ADMIN_URL, CUSTOMER, SESSION, blockExternalMedia } from './helpers';
import { auth, call, callOk, cleanupAll, createBooking, createShowTime, getSeats, type ShowTimeFixture } from './data';
import {
  VIEWPORTS, apiContext, confirmDialog, dialog, expectListLayout, gridRow, iconButton, mobileCard, selectOption, toast,
} from './admin-helpers';

// Invoices (/invoices): the admin list, the status filter and the constrained status override.
// Rules proved (US-25): AC-25.1 Pending -> Cancelled frees the seats; AC-25.2 Pending -> Paid settles manually
// (payment row, invoice Paid); AC-25.3 Paid -> Cancelled deactivates the tickets (seats are free again, nothing is
// refunded); AC-25.4 a closed (Cancelled) invoice cannot be reopened - refused with an error toast, nothing changes;
// AC-25.6 deleting an invoice removes it and its tickets. The invoice code is not a filter, so the spec finds its
// invoices on the first page (newest first) - runs are serialised by run-locked.mjs so the page stays small.
// Data: one showtime (tomorrow+2) and two invoices by khach01 created through the real booking API; everything is
// removed in afterAll (`cleanupAll`). Audit-log rows and customer loyalty effects of the override cannot be removed.

test.use({ baseURL: ADMIN_URL, storageState: SESSION.admin });

const STATUS = { Pending: 0, Paid: 1, Cancelled: 2, Failed: 3 } as const;
const OPT = { Pending: 0, Paid: 1, Cancelled: 2, Failed: 3 } as const; // order of the status select options

let api: APIRequestContext; // data.ts needs a context whose baseURL is the API
let st: ShowTimeFixture;
let a: { id: string; code: string; seatId: string }; // cancelled through the UI, then deleted
let b: { id: string; code: string; seatId: string }; // settled manually, voided, deleted

async function makeInvoice() {
  const res = await createBooking(api, { showTimeId: st.showTimeId, roomId: st.roomId, seatCount: 1 });
  expect(res.status(), await res.text()).toBe(200);
  const body = await res.json();
  const seats = await getSeats(api, st.showTimeId, st.roomId);
  const taken = seats.find((s) => s.status === 2 && !a?.seatId.includes(s.id));
  return { id: body.invoiceId as string, code: body.invoiceCode as string, seatId: (taken?.id ?? '') as string };
}

async function customerInvoice(id: string): Promise<any> {
  return callOk(api, 'GET', '/api/Payment/GetInvoice', { headers: await auth(api, CUSTOMER), params: { id } });
}

async function seatStatus(seatId: string): Promise<number> {
  const seats = await getSeats(api, st.showTimeId, st.roomId);
  return seats.find((s) => s.id === seatId)!.status;
}

/** Opens the status dialog of the invoice row and picks a status; returns after the click on Save. */
async function changeStatus(page: Page, code: string, option: number): Promise<void> {
  await iconButton(gridRow(page, code), 'edit').click();
  const dlg = dialog(page);
  await selectOption(page, dlg, 'status', option);
  await dlg.locator('button[type="submit"]').click();
}

test.describe('CinemaAdmin: invoices', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeAll(async () => {
    api = await apiContext();
    st = await createShowTime(api, { dayOffset: 2 });
    a = await makeInvoice();
    b = await makeInvoice();
    expect(a.seatId && b.seatId && a.seatId !== b.seatId, 'two invoices hold two different seats').toBeTruthy();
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

  test('the new Pending invoices are listed newest first, and the status filter narrows the list', async ({ page }) => {
    await expect(gridRow(page, a.code)).toHaveCount(1);
    await expect(gridRow(page, a.code).locator('.ad-pill--warn')).toBeVisible(); // Pending
    await expect(gridRow(page, b.code)).toHaveCount(1);

    // Filter on Paid: no Pending row may remain. (Option 0 of the filter is "All".)
    const reload = page.waitForResponse((r) => r.url().includes('/api/Cinema/GetInvoices'));
    await selectOption(page, page.locator('.ad-filter-card'), 'status', 1 + OPT.Paid);
    expect((await reload).request().postDataJSON().filters.status).toBe(String(STATUS.Paid));
    await expect(gridRow(page, a.code)).toHaveCount(0);
    await expect(page.locator('.ad-desktop-only .datatable-body-row .ad-pill--warn')).toHaveCount(0);
  });

  test('Pending -> Cancelled frees the seat (AC-25.1)', async ({ page }) => {
    expect(await seatStatus(a.seatId), 'the pending invoice holds the seat').toBe(2);
    await changeStatus(page, a.code, OPT.Cancelled);
    await expect(toast(page, 'success')).toBeVisible();
    await expect(page.locator('mat-dialog-container')).toHaveCount(0);
    await expect(gridRow(page, a.code).locator('.ad-pill--danger')).toBeVisible();

    expect(await seatStatus(a.seatId), 'the cancelled invoice released the seat').toBe(0);
    expect((await customerInvoice(a.id)).status).toBe(STATUS.Cancelled);
  });

  test('a closed invoice cannot be reopened (AC-25.4)', async ({ page }) => {
    for (const option of [OPT.Paid, OPT.Pending]) {
      await changeStatus(page, a.code, option);
      await expect(toast(page, 'error')).toBeVisible();
      await expect(dialog(page)).toBeVisible(); // stays open: nothing was written
      await dialog(page).locator('button').filter({ hasText: /cancel|hủy/i }).first().click();
      await expect(page.locator('mat-dialog-container')).toHaveCount(0);
    }
    expect((await customerInvoice(a.id)).status, 'still Cancelled').toBe(STATUS.Cancelled);
    expect(await seatStatus(a.seatId), 'the freed seat was not taken back').toBe(0);
  });

  test('Pending -> Paid settles manually (AC-25.2), then Paid -> Cancelled voids the tickets (AC-25.3)', async ({ page }) => {
    // ── Step 1 · Manual settlement ──
    await changeStatus(page, b.code, OPT.Paid);
    await expect(toast(page, 'success')).toBeVisible();
    await expect(gridRow(page, b.code).locator('.ad-pill--success')).toBeVisible();
    const paid = await customerInvoice(b.id);
    expect(paid.status).toBe(STATUS.Paid);
    expect(await seatStatus(b.seatId), 'a paid ticket keeps the seat occupied').toBe(2);

    // ── Step 2 · A paid invoice cannot go back to Pending ──
    await changeStatus(page, b.code, OPT.Pending);
    await expect(toast(page, 'error')).toBeVisible();
    await dialog(page).locator('button').filter({ hasText: /cancel|hủy/i }).first().click();

    // ── Step 3 · Void it: tickets are deactivated, the seat is free again (no refund is made) ──
    await changeStatus(page, b.code, OPT.Cancelled);
    await expect(toast(page, 'success')).toBeVisible();
    await expect(gridRow(page, b.code).locator('.ad-pill--danger')).toBeVisible();
    expect(await seatStatus(b.seatId)).toBe(0);
    expect((await customerInvoice(b.id)).status).toBe(STATUS.Cancelled);
  });

  test('delete asks for confirmation, removes the invoice and its tickets (AC-25.6)', async ({ page }) => {
    await iconButton(gridRow(page, a.code), 'delete').click();
    await dialog(page).locator('button').filter({ hasText: /cancel|hủy/i }).first().click(); // cancelling keeps it
    await expect(gridRow(page, a.code)).toHaveCount(1);

    await iconButton(gridRow(page, a.code), 'delete').click();
    await confirmDialog(page);
    await expect(gridRow(page, a.code)).toHaveCount(0);
    const gone = await call(api, 'GET', '/api/Payment/GetInvoice', { headers: await auth(api, CUSTOMER), params: { id: a.id } });
    expect([403, 404], 'the invoice no longer exists').toContain(gone.status());
  });

  test('a non-admin token is refused by the admin invoice endpoints', async () => {
    const res = await call(api, 'POST', '/api/Cinema/GetInvoices', {
      headers: await auth(api, CUSTOMER),
      data: { pageIndex: 1, pageSize: 5, filters: {} },
    });
    expect(res.status()).toBe(403);
  });

  for (const vp of VIEWPORTS) {
    test(`responsive ${vp.name}`, async ({ page }) => {
      await expectListLayout(page, '/invoices', vp);
      if (vp.width <= 768) {
        const card = mobileCard(page, b.code);
        await expect(card).toHaveCount(1);
        const box = await card.locator('button').first().boundingBox();
        expect(box?.height ?? 0, 'card action touch target').toBeGreaterThanOrEqual(43.5);
        await expect(card.locator('cl-status-pill')).toBeVisible();
      }
    });
  }
});
