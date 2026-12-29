import { test, expect } from './fixtures';
import { ADMIN_URL, SESSION, blockExternalMedia, uniqueName } from './helpers';
import {
  VIEWPORTS, adminList, cancelDialog, confirmDialog, dialog, ensureFixtureTheater, expectTabLayout, fill, gridRow, hasHorizontalScroll,
  iconButton, openTheaterTab, purge, saveDialog, tabAdd, toast, THEATER_TAB,
} from './admin-helpers';

// Theater tab "Time slots" (/theaters/:id, tab "Time slots"): named daily windows that the ticket-price matrix is built on.
// Rules proved (TimeSlotManager): times are HH:mm, a slot must end after it starts, and a theater cannot have two slots
// with overlapping hours; the tab scopes everything to the theater (a slot made here is not in another theater).
// Data: slots named `e2e-slot-*` inside the stable `e2e-fixture-theater`; each is deleted through the UI, afterAll purges.

test.use({ baseURL: ADMIN_URL, storageState: SESSION.admin });

const PREFIX = 'e2e-slot';
const slot = uniqueName(PREFIX);
let theater: { id: string; name: string };

test.describe('CinemaAdmin: theater time slots', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeAll(async ({ request }) => {
    theater = await ensureFixtureTheater(request);
  });
  test.afterAll(async ({ request }) => {
    await purge(request, 'GetTimeSlots', 'DeleteTimeSlot', 'name', PREFIX, 'name', {});
  });
  test.beforeEach(async ({ page }) => {
    await blockExternalMedia(page);
  });

  test('validation: name is required, end must be after start', async ({ page }) => {
    const body = await openTheaterTab(page, theater.id, THEATER_TAB.timeSlots);
    await tabAdd(page, body);
    const dlg = dialog(page);
    await dlg.locator('button[type="submit"]').click();
    await expect(dlg.locator('mat-error').first()).toBeVisible();

    // The server refuses an end before the start and shows the reason as an error toast; the dialog stays open.
    await fill(dlg, 'name', slot);
    await fill(dlg, 'startTime', '12:00');
    await fill(dlg, 'endTime', '08:00');
    await dlg.locator('button[type="submit"]').click();
    await expect(toast(page, 'error')).toBeVisible();
    await expect(dlg).toBeVisible();
    await cancelDialog(page);
  });

  test('create, edit and delete a slot; an overlapping slot is refused', async ({ page, request }) => {
    const body = await openTheaterTab(page, theater.id, THEATER_TAB.timeSlots);

    // ── Step 1 · create 03:00-05:00 (night hours no real slot uses) ──
    await tabAdd(page, body);
    await fill(dialog(page), 'name', slot);
    await fill(dialog(page), 'startTime', '03:00');
    await fill(dialog(page), 'endTime', '05:00');
    await saveDialog(page);
    await expect(toast(page, 'success')).toBeVisible();
    const row = gridRow(page, slot);
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('03:00');
    await expect(row).toContainText('05:00');

    // ── Step 2 · an overlapping slot in the same theater is refused ──
    await tabAdd(page, body);
    await fill(dialog(page), 'name', `${slot}-b`);
    await fill(dialog(page), 'startTime', '04:00');
    await fill(dialog(page), 'endTime', '06:00');
    await dialog(page).locator('button[type="submit"]').click();
    await expect(toast(page, 'error')).toBeVisible();
    await expect(dialog(page)).toBeVisible();
    await cancelDialog(page);
    const slots = await adminList<any>(request, 'GetTimeSlots', { theaterId: theater.id });
    expect(slots.filter((s) => s.name.startsWith(slot))).toHaveLength(1);

    // ── Step 3 · edit the end time ──
    await iconButton(row, 'edit').click();
    await expect(dialog(page).locator('[formcontrolname="name"]')).toHaveValue(slot);
    await fill(dialog(page), 'endTime', '04:30');
    await saveDialog(page);
    await expect(gridRow(page, slot)).toContainText('04:30');

    // ── Step 4 · delete ──
    await iconButton(gridRow(page, slot), 'delete').click();
    await confirmDialog(page);
    await expect(gridRow(page, slot)).toHaveCount(0);
  });

  for (const vp of VIEWPORTS) {
    test(`responsive ${vp.name}`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await openTheaterTab(page, theater.id, THEATER_TAB.timeSlots);
      await expectTabLayout(page, vp);
    });
  }
});
