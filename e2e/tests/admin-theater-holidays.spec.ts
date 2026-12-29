import { test, expect } from './fixtures';
import { ADMIN_URL, SESSION, blockExternalMedia, uniqueName } from './helpers';
import { dayString } from './staff-helpers';
import { VIEWPORTS, confirmDialog, adminApi, adminList, dialog, ensureFixtureTheater, fill, hasHorizontalScroll, openTheaterTab, saveDialog, THEATER_TAB,
} from './admin-helpers';

// Holiday slot pricing, the sidebar of the "Ticket prices" tab (/theaters/:id, tab "Ticket prices").
// A holiday has a default multiplier for the whole day (shared by every theater, edited on /holidays); this theater can
// override the multiplier per time slot. On a holiday the holiday multiplier wins outright over the weekday matrix (AC-20.7),
// so these overrides are what customers pay that day. Proves: a holiday listed in the sidebar shows its default multiplier and
// one chip per time slot of this theater at that default; overriding a slot saves a HolidayTimeSlotPrice scoped to this theater
// and slot (GetHolidayTimeSlotPrices), the chip shows the own value; "use default" removes the override; a multiplier below
// 0.05 is refused by the form (and 0 by the API: "must be greater than 0").
// Data: one `e2e-hol-*` holiday dated 2026-12-03 (an early date: the sidebar lists the first holidays by date) and one `e2e-hs-*` time slot (03:00-04:00-ish) in the stable
// `e2e-fixture-theater`; the overrides, the slot and the holiday are removed in afterAll.

test.use({ baseURL: ADMIN_URL, storageState: SESSION.admin });

const holidayName = uniqueName('e2e-hol');
const slotName = uniqueName('e2e-hs');
let theater: { id: string; name: string };
let holidayId = '';
let slotId = '';
let roomTypeId = '';

test.describe('CinemaAdmin: theater holiday slot pricing', () => {
  test.describe.configure({ mode: 'serial' });
  test.beforeAll(async ({ request }) => {
    theater = await ensureFixtureTheater(request);
    // A date computed from today, never a literal: the screen lists upcoming holidays, so a hard-coded date
    // silently stops being one and this spec starts failing on the calendar rather than on the code.
    // dayString, not toISOString: the business date is theater time (TZ pinned to Asia/Ho_Chi_Minh).
    const future = new Date();
    future.setDate(future.getDate() + 60);
    const h = await adminApi(request, 'POST', 'CreateHoliday', { data: { name: holidayName, date: dayString(future), priceMultiplier: 1.6 } });
    expect(h.status(), await h.text()).toBe(200);
    holidayId = (await h.json()).id;
    const s = await adminApi(request, 'POST', 'CreateTimeSlot', { data: { theaterId: theater.id, name: slotName, startTime: '21:00', endTime: '22:00' } });
    expect(s.status(), await s.text()).toBe(200);
    slotId = (await s.json()).id;
    // the sidebar and matrix only render once the theater has a room type AND a time slot
    const rt = await adminApi(request, 'POST', 'CreateRoomType', { data: { theaterId: theater.id, name: uniqueName('e2e-hs-rt'), turnoverBufferMinutes: 0 } });
    expect(rt.status(), await rt.text()).toBe(200);
    roomTypeId = (await rt.json()).id;
  });
  test.afterAll(async ({ request }) => {
    await adminApi(request, 'DELETE', 'DeleteHoliday', { query: { id: holidayId } });
    await adminApi(request, 'DELETE', 'DeleteTimeSlot', { query: { id: slotId } });
    await adminApi(request, 'DELETE', 'DeleteRoomType', { query: { id: roomTypeId } });
  });
  test.beforeEach(async ({ page }) => {
    await blockExternalMedia(page);
  });

  const holidayRow = (page: any) => page.locator('.hs-row').filter({ hasText: holidayName });
  const chip = (page: any) => holidayRow(page).locator('.hs-chip').filter({ hasText: slotName });
  const overrides = async (request: any) =>
    (await adminList<any>(request, 'GetHolidayTimeSlotPrices', { holidayId, theaterId: theater.id })).filter((p) => p.timeSlotId === slotId);

  test('the holiday is listed with its default multiplier and a chip per time slot', async ({ page }) => {
    await openTheaterTab(page, theater.id, THEATER_TAB.ticketPrices);
    await expect(holidayRow(page)).toHaveCount(1);
    await expect(holidayRow(page).locator('.ad-pill--warn')).toContainText('1.6');
    await expect(chip(page)).toHaveCount(1);
    await expect(chip(page)).toContainText('1.6');
    await expect(chip(page)).not.toHaveClass(/hs-chip--own/); // inherits the holiday default
  });

  test('override one slot for this theater, refuse an invalid multiplier, then use the default again', async ({ page, request }) => {
    await openTheaterTab(page, theater.id, THEATER_TAB.ticketPrices);
    await chip(page).click();
    let dlg = dialog(page);
    await fill(dlg, 'priceMultiplier', 0.04);
    await dlg.locator('button[type="submit"]').click();
    await expect(dlg).toBeVisible(); // below the 0.05 minimum
    const direct = await adminApi(request, 'POST', 'UpsertHolidayTimeSlotPrices', {
      data: { holidayId, theaterId: theater.id, items: [{ timeSlotId: slotId, priceMultiplier: 0 }] },
    });
    expect(direct.status(), 'a zero multiplier is refused by the API').toBe(400);

    await fill(dlg, 'priceMultiplier', 2.4);
    await saveDialog(page);
    await expect(chip(page)).toContainText('2.4');
    await expect(chip(page)).toHaveClass(/hs-chip--own/);
    const saved = await overrides(request);
    expect(saved).toHaveLength(1);
    expect(saved[0].priceMultiplier).toBe(2.4);

    await chip(page).click();
    dlg = dialog(page);
    await dlg.locator('button[color="warn"]').click();
    if (await page.locator('mat-dialog-container').count() > 1) {
      await confirmDialog(page); // "use default" asks for confirmation
    }
    await expect(page.locator('mat-dialog-container')).toHaveCount(0);
    await expect(chip(page)).toContainText('1.6');
    expect(await overrides(request)).toHaveLength(0);
  });

  for (const vp of VIEWPORTS) {
    test(`responsive ${vp.name}: the sidebar fits without page scroll`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await openTheaterTab(page, theater.id, THEATER_TAB.ticketPrices);
      await expect(holidayRow(page)).toBeVisible();
      expect(await hasHorizontalScroll(page)).toBe(false);
    });
  }
});
