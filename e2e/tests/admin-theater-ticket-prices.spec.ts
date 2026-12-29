import { test, expect } from './fixtures';
import { ADMIN_URL, SESSION, blockExternalMedia, uniqueName } from './helpers';
import {
  VIEWPORTS, confirmDialog, adminApi, adminList, cancelDialog, dialog, ensureFixtureTheater, fill, hasHorizontalScroll, openTheaterTab, saveDialog, THEATER_TAB,
} from './admin-helpers';

// Theater tab "Ticket prices" (/theaters/:id, tab "Ticket prices"): the weekly price matrix, one timeline per weekday, one segment per
// time slot, for the selected room type. A segment shows the multiplier applied to the base ticket price (default 1.0x);
// clicking it opens a dialog to set the multiplier for one or several weekdays (pricing formula in business-rules.md section 4).
// Rules proved: the multiplier must be > 0 (min 0.05: the form refuses 0.04, TicketPriceManager refuses 0 for a direct call);
// saving for two weekdays creates two rows (one per day, unique per room type + slot + day); the segment shows the new
// multiplier; "reset to default" deletes the row so the segment returns to 1.0x; the matrix is only offered once the
// theater has a room type AND a time slot (prerequisite hint otherwise).
// Data: `e2e-tp-*` room type + time slot (created through the API) in the stable `e2e-fixture-theater`; the price rows,
// the slot and the room type are removed in afterAll.

test.use({ baseURL: ADMIN_URL, storageState: SESSION.admin });

const PREFIX = 'e2e-tp';
const roomTypeName = uniqueName(`${PREFIX}-rt`);
const slotName = uniqueName(`${PREFIX}-slot`);
let theater: { id: string; name: string };
let roomTypeId = '';
let slotId = '';

test.describe('CinemaAdmin: theater ticket prices', () => {
  test.describe.configure({ mode: 'serial' });
  test.beforeAll(async ({ request }) => {
    theater = await ensureFixtureTheater(request);
    const rt = await adminApi(request, 'POST', 'CreateRoomType', { data: { theaterId: theater.id, name: roomTypeName, turnoverBufferMinutes: 0 } });
    expect(rt.status(), await rt.text()).toBe(200);
    roomTypeId = (await rt.json()).id;
    const ts = await adminApi(request, 'POST', 'CreateTimeSlot', { data: { theaterId: theater.id, name: slotName, startTime: '01:00', endTime: '02:30' } });
    expect(ts.status(), await ts.text()).toBe(200);
    slotId = (await ts.json()).id;
  });
  test.afterAll(async ({ request }) => {
    for (const p of await adminList<any>(request, 'GetTicketPrices', { theaterId: theater.id, roomTypeId })) {
      await adminApi(request, 'DELETE', 'DeleteTicketPrice', { query: { id: p.id } });
    }
    await adminApi(request, 'DELETE', 'DeleteTimeSlot', { query: { id: slotId } });
    await adminApi(request, 'DELETE', 'DeleteRoomType', { query: { id: roomTypeId } });
  });
  test.beforeEach(async ({ page }) => {
    await blockExternalMedia(page);
  });

  const segments = (page: any) => page.locator('.mat-mdc-tab-body-active .tp-segment').filter({ hasText: slotName });

  test('the matrix shows one segment per weekday for the slot at the default 1.0x', async ({ page }) => {
    await openTheaterTab(page, theater.id, THEATER_TAB.ticketPrices);
    await page.locator('.tp-roomtype-pill').filter({ hasText: roomTypeName }).click();
    await expect(segments(page)).toHaveCount(7);
    await expect(segments(page).first()).toContainText('1.0');
    await expect(segments(page).first()).toHaveClass(/tp-segment--default/);
  });

  test('set 1.5x for two weekdays, then reset one to default', async ({ page, request }) => {
    await openTheaterTab(page, theater.id, THEATER_TAB.ticketPrices);
    await page.locator('.tp-roomtype-pill').filter({ hasText: roomTypeName }).click();

    // ── validation: 0.04 is below the minimum ──
    await segments(page).first().click();
    let dlg = dialog(page);
    await fill(dlg, 'priceMultiplier', 0.04);
    await dlg.locator('button[type="submit"]').click();
    await expect(dlg).toBeVisible();
    expect((await adminApi(request, 'POST', 'CreateTicketPrice', { data: { theaterId: theater.id, roomTypeId, timeSlotId: slotId, dayOfWeek: 1, priceMultiplier: 0 } })).status()).toBe(400);

    // ── save 1.5x for the opened day plus one more day chip ──
    await fill(dlg, 'priceMultiplier', 1.5);
    const chips = dlg.locator('.tp-day-chip');
    const selectedBefore = await dlg.locator('.tp-day-chip--selected').count();
    expect(selectedBefore).toBe(1); // the day of the clicked segment is preselected
    await dlg.locator('.tp-day-chip:not(.tp-day-chip--selected)').first().click();
    await expect(dlg.locator('.tp-day-chip--selected')).toHaveCount(2);
    await saveDialog(page);

    const rows = await adminList<any>(request, 'GetTicketPrices', { theaterId: theater.id, roomTypeId });
    expect(rows).toHaveLength(2);
    expect(rows.every((r) => r.priceMultiplier === 1.5 && r.timeSlotId === slotId)).toBe(true);
    expect(new Set(rows.map((r) => r.dayOfWeek)).size, 'one row per weekday').toBe(2);
    await expect(segments(page).filter({ hasText: '1.5' })).toHaveCount(2);

    // ── reset one day to default: its row is deleted, the segment is 1.0x again ──
    await segments(page).filter({ hasText: '1.5' }).first().click();
    dlg = dialog(page);
    await dlg.locator('button[color="warn"]').click();
    if (await page.locator('mat-dialog-container').count() > 1) {
      await confirmDialog(page); // "reset to default" asks for confirmation
    }
    await expect(page.locator('mat-dialog-container')).toHaveCount(0);
    await expect(segments(page).filter({ hasText: '1.5' })).toHaveCount(1);
    expect(await adminList<any>(request, 'GetTicketPrices', { theaterId: theater.id, roomTypeId })).toHaveLength(1);
    void cancelDialog;
  });

  test('a theater without a time slot shows the prerequisite hint instead of the matrix', async ({ page, request }) => {
    const bare = await adminApi(request, 'POST', 'CreateTheater', { data: { name: uniqueName('e2e-theater-bare'), address: 'x', city: 'x', maxSeatsPerBooking: 10 } });
    const t = await bare.json();
    try {
      await openTheaterTab(page, t.id, THEATER_TAB.ticketPrices);
      await expect(page.locator('.mat-mdc-tab-body-active .tp-layout')).toHaveCount(0);
      await expect(page.locator('.mat-mdc-tab-body-active p.ad-sub').last()).toBeVisible();
    } finally {
      await adminApi(request, 'DELETE', 'DeleteTheater', { query: { id: t.id } }); // deactivated: hidden from every list
    }
  });

  for (const vp of VIEWPORTS) {
    test(`responsive ${vp.name}: the timeline fits without page scroll`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await openTheaterTab(page, theater.id, THEATER_TAB.ticketPrices);
      await page.locator('.tp-roomtype-pill').filter({ hasText: roomTypeName }).click();
      await expect(segments(page).first()).toBeVisible();
      expect(await hasHorizontalScroll(page)).toBe(false);
    });
  }
});
