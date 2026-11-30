import { test, expect, type Page } from './fixtures';
import { ADMIN_URL, SESSION, blockExternalMedia, uniqueName } from './helpers';
import {
  PNG_1PX, VIEWPORTS, adminList, clickAdd, confirmDialog, dialog, expectListLayout, fill, filterBy, gridRow, iconButton, purge,
  selectOption, toast,
} from './admin-helpers';

// Promotion programs (/promotion-programs): the single promotion/pricing screen, a 5-step wizard
// (1 basics + banner, 2 mechanic, 3 eligibility, 4 dates + schedule + channels, 5 trigger).
// Rules proved (US-21): AC-21.1 a valid program is stored with its theater/day/time schedule and channel scope;
// AC-21.2 auto-apply is not offered for the Info mechanic or Student/Teacher eligibility, and a program is triggered by a
// code OR auto-apply, never both (the UI makes it one three-way choice); AC-21.3 duplicate code, a fixed price with no
// price rows, a percent outside 0-100 and an end date before the start are refused by the server and shown as a toast
// while the wizard stays open. Also: banner upload, required title sends the admin back to step 1, published filter,
// delete, responsive list.
// Data: `e2e-promo-*` programs, all deleted in the test or in afterAll; the uploaded 1px banner stays on the server disk.

test.use({ baseURL: ADMIN_URL, storageState: SESSION.admin });

const PREFIX = 'e2e-promo';
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const TODAY = iso(new Date());
const IN_30 = iso(new Date(Date.now() + 30 * 86_400_000));

const MECHANIC = { Info: 0, FixedPrice: 1, PercentOff: 2 } as const;
const stepDot = (page: Page, i: number) => dialog(page).locator('.dlg-step-dot').nth(i);
const goStep = async (page: Page, i: number) => stepDot(page, i).click();

async function startWizard(page: Page, title: string): Promise<void> {
  await clickAdd(page);
  await fill(dialog(page), 'title', title);
}

async function setDates(page: Page, start = TODAY, end = IN_30): Promise<void> {
  await goStep(page, 3);
  await fill(dialog(page), 'startDate', start);
  await fill(dialog(page), 'endDate', end);
}

/** Saves from the last step and returns the response (the wizard only shows Save on step 5). */
async function save(page: Page) {
  await goStep(page, 4);
  const res = page.waitForResponse((r) => /\/api\/Cinema\/(Create|Update)PromotionProgram/.test(r.url()));
  await dialog(page).locator('button[type="submit"]').click();
  return res;
}

test.describe('CinemaAdmin: promotion programs', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeEach(async ({ page }) => {
    await blockExternalMedia(page);
    await page.goto('/promotion-programs');
    await expect(page.locator('.ad-page-header h1')).toBeVisible({ timeout: 20_000 });
  });

  test.afterAll(async ({ request }) => {
    await purge(request, 'GetPromotionPrograms', 'DeletePromotionProgram', 'title', PREFIX, 'keyword');
  });

  test('validation: a missing title sends the admin back to step 1', async ({ page }) => {
    await clickAdd(page);
    await setDates(page);
    await goStep(page, 4);
    await dialog(page).locator('button[type="submit"]').click();
    await expect(dialog(page)).toBeVisible();
    await expect(stepDot(page, 0)).toHaveClass(/is-active/); // lands on the first invalid step
    await expect(dialog(page).locator('mat-error').first()).toBeVisible();
  });

  test('auto-apply is not offered for Info or Student/Teacher programs; a code is required in code mode', async ({ page }) => {
    await startWizard(page, uniqueName(PREFIX));
    // Default mechanic is Info: display-only, nothing to apply automatically (AC-21.2).
    await goStep(page, 4);
    await expect(dialog(page).locator('mat-button-toggle[value="auto"]')).toHaveClass(/mat-button-toggle-disabled/);

    // Percent-off makes auto-apply available again ...
    await goStep(page, 1);
    await selectOption(page, dialog(page), 'mechanic', MECHANIC.PercentOff);
    await goStep(page, 4);
    await expect(dialog(page).locator('mat-button-toggle[value="auto"]')).not.toHaveClass(/mat-button-toggle-disabled/);

    // ... but Student/Teacher eligibility removes it again (no way to verify the status online).
    await goStep(page, 2);
    await selectOption(page, dialog(page), 'eligibility', 2);
    await goStep(page, 4);
    await expect(dialog(page).locator('mat-button-toggle[value="auto"]')).toHaveClass(/mat-button-toggle-disabled/);

    // Code mode needs a code; the code field only exists in that mode (a code and auto-apply are exclusive).
    await expect(dialog(page).locator('[formcontrolname="code"]')).toHaveCount(0);
    await dialog(page).locator('mat-button-toggle[value="code"] button').click();
    await expect(dialog(page).locator('[formcontrolname="code"]')).toBeVisible();
    await dialog(page).locator('mat-button-toggle[value="auto"]').click({ force: true });
    await expect(dialog(page).locator('[formcontrolname="code"]')).toBeVisible(); // a disabled toggle does not switch the mode
    await dialog(page).locator('button').filter({ hasText: /cancel|hủy/i }).first().click();
  });

  test('server rules: percent out of range, fixed price without rows, end before start', async ({ page }) => {
    const title = uniqueName(PREFIX);
    await startWizard(page, title);
    await setDates(page);

    // ── Percent off must be greater than 0 and at most 100: the input allows 0 (min=0), the server refuses it ──
    await goStep(page, 1);
    await selectOption(page, dialog(page), 'mechanic', MECHANIC.PercentOff);
    await dialog(page).locator('input[formcontrolname="percentOff"]').fill('0');
    let res = await save(page);
    expect(res.status()).toBe(400);
    await expect(toast(page, 'error')).toBeVisible();
    await expect(dialog(page)).toBeVisible();

    // ── Fixed price needs at least one price row ──
    await goStep(page, 1);
    await selectOption(page, dialog(page), 'mechanic', MECHANIC.FixedPrice);
    res = await save(page);
    expect(res.status()).toBe(400);
    await expect(toast(page, 'error')).toBeVisible();

    // ── End date before the start date ──
    await goStep(page, 1);
    await selectOption(page, dialog(page), 'mechanic', MECHANIC.PercentOff);
    await dialog(page).locator('input[formcontrolname="percentOff"]').fill('10');
    await setDates(page, IN_30, TODAY);
    res = await save(page);
    expect(res.status()).toBe(400);
    await expect(toast(page, 'error')).toBeVisible();
    await dialog(page).locator('button').filter({ hasText: /cancel|hủy/i }).first().click();
  });

  test('a percent above 100 shows an error and returns to the step that holds it', async ({ page }) => {
    // Regression: percentOff only had min/max attributes, so at 150 the form was invalid but the field showed no error and
    // it belonged to no step: Save did nothing and gave no feedback. It now jumps back to the Pricing step with a message.
    await startWizard(page, uniqueName(PREFIX));
    await setDates(page);
    await goStep(page, 1);
    await selectOption(page, dialog(page), 'mechanic', MECHANIC.PercentOff);
    await dialog(page).locator('input[formcontrolname="percentOff"]').fill('150');
    await goStep(page, 4);
    await dialog(page).locator('button[type="submit"]').click();
    // Save was pressed on the last step; the dialog must go back to the step holding the bad value and say what is wrong.
    await expect(dialog(page).locator('input[formcontrolname="percentOff"]'), 'back on the Pricing step').toBeVisible();
    await expect(dialog(page).locator('mat-error').first()).toContainText(/0.{1,12}100/);
  });

  test('create a scoped percent-off program with a banner, a theater/day/time schedule and a code', async ({ page, request }) => {
    const title = uniqueName(PREFIX);
    const code = `E2E${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
    const theaters = await adminList<any>(request, 'GetTheaters', {}, 5);
    const theater = theaters[0];

    await startWizard(page, title);
    const dlg = dialog(page);

    // ── Step 1 · basics, banner upload, published ──
    await fill(dlg, 'summary', 'e2e summary');
    const up = page.waitForResponse((r) => r.url().includes('/api/Cinema/UploadImage'));
    await dlg.locator('input[type="file"]').setInputFiles({ name: 'banner.png', mimeType: 'image/png', buffer: PNG_1PX });
    expect((await up).status()).toBe(200);
    await expect(dlg.locator('.pp-banner-preview img')).toBeVisible();
    await dlg.locator('mat-slide-toggle[formcontrolname="isPublished"] button').click();

    // ── Step 2 · mechanic: 15% off ──
    await goStep(page, 1);
    await selectOption(page, dlg, 'mechanic', MECHANIC.PercentOff);
    await dlg.locator('input[formcontrolname="percentOff"]').fill('15');

    // ── Step 4 · dates, one schedule row (theater, 18:00-22:00, Mon + Sat), exclude holidays, Online only, max tickets ──
    await setDates(page);
    await dlg.locator('button').filter({ has: page.locator('mat-icon:text-is("add")') }).last().click(); // add schedule row
    const row = dlg.locator('.pp-schedule-row').first();
    await selectOption(page, row, 'theaterId', theater.name);
    await fill(row, 'startTimeOfDay', '18:00');
    await fill(row, 'endTimeOfDay', '22:00');
    await row.locator('.pp-chip').nth(0).click(); // Monday
    await row.locator('.pp-chip').nth(5).click(); // Saturday
    await dlg.locator('mat-slide-toggle[formcontrolname="excludeHolidays"] button').click();
    await dlg.locator('.pp-chips').last().locator('.pp-chip').first().click(); // Online channel
    await fill(dlg, 'maxTicketsPerTransaction', 4);

    // ── Step 5 · triggered by a customer-entered code ──
    await goStep(page, 4);
    await dlg.locator('mat-button-toggle[value="code"] button').click();
    await fill(dlg, 'code', code);
    await fill(dlg, 'maxUsage', 5);

    const res = await save(page);
    expect(res.status(), await res.text()).toBe(200);
    await expect(page.locator('mat-dialog-container')).toHaveCount(0);

    // ── The server stored the scope exactly as entered ──
    const [saved] = await adminList<any>(request, 'GetPromotionPrograms', { keyword: title });
    expect(saved.percentOff).toBe(15);
    expect(saved.code?.toUpperCase()).toBe(code);
    expect(saved.autoApply).toBe(false);
    expect(saved.excludeHolidays).toBe(true);
    expect(saved.maxTicketsPerTransaction).toBe(4);
    expect(saved.allowedChannelsMask).toBe(1);
    expect(saved.bannerUrl).toBeTruthy();
    expect(saved.schedules).toHaveLength(1);
    expect(saved.schedules[0].theaterId).toBe(theater.id);
    expect(saved.schedules[0].daysOfWeekMask, 'Monday (bit 1) + Saturday (bit 6)').toBe((1 << 1) | (1 << 6));
    expect(saved.schedules[0].startTimeOfDay).toMatch(/^18:00/);
    expect(saved.schedules[0].endTimeOfDay).toMatch(/^22:00/);

    // ── The list shows it published, filterable by keyword and by the published flag ──
    await filterBy(page, 'GetPromotionPrograms', 'keyword', title);
    const listed = gridRow(page, title);
    await expect(listed).toHaveCount(1);
    await expect(listed.locator('.ad-pill--success')).toBeVisible();

    // ── Re-open: the schedule and channel survive the round trip ──
    await iconButton(listed, 'edit').click();
    await goStep(page, 3);
    const row2 = dialog(page).locator('.pp-schedule-row').first();
    await expect(row2.locator('.pp-chip--active')).toHaveCount(2);
    await expect(row2.locator('[formcontrolname="startTimeOfDay"]')).toHaveValue('18:00');
    await expect(dialog(page).locator('.pp-chips').last().locator('.pp-chip--active')).toHaveCount(1);
    await dialog(page).locator('button').filter({ hasText: /cancel|hủy/i }).first().click();

    // ── Duplicate code on a second program is refused (AC-21.3) ──
    const second = uniqueName(PREFIX);
    await startWizard(page, second);
    await setDates(page);
    await goStep(page, 1);
    await selectOption(page, dialog(page), 'mechanic', MECHANIC.PercentOff);
    await dialog(page).locator('input[formcontrolname="percentOff"]').fill('5');
    await goStep(page, 4);
    await dialog(page).locator('mat-button-toggle[value="code"] button').click();
    await fill(dialog(page), 'code', code);
    const dup = await save(page);
    expect(dup.status(), 'the same code cannot be used by two programs').toBe(400);
    await expect(toast(page, 'error')).toBeVisible();
    await dialog(page).locator('button').filter({ hasText: /cancel|hủy/i }).first().click();

    // ── Published filter: unpublished hides it ──
    const reload = page.waitForResponse((r) => r.url().includes('/api/Cinema/GetPromotionPrograms'));
    await selectOption(page, page.locator('.ad-filter-card'), 'isPublished', 2);
    await reload;
    await expect(gridRow(page, title)).toHaveCount(0);

    // ── Delete ──
    await selectOption(page, page.locator('.ad-filter-card'), 'isPublished', 0);
    await filterBy(page, 'GetPromotionPrograms', 'keyword', title);
    await iconButton(gridRow(page, title), 'delete').click();
    await confirmDialog(page);
    await expect(gridRow(page, title)).toHaveCount(0);
  });

  test('a filter with no match shows no rows', async ({ page }) => {
    await filterBy(page, 'GetPromotionPrograms', 'keyword', `zz-none-${Date.now()}`);
    await expect(page.locator('.ad-desktop-only .datatable-body-row')).toHaveCount(0);
  });

  for (const vp of VIEWPORTS) {
    test(`responsive ${vp.name}`, async ({ page }) => {
      await expectListLayout(page, '/promotion-programs', vp);
      if (vp.width <= 768) {
        // the wizard dialog must fit the phone viewport
        await page.locator('.ad-page-header .ad-toolbar button').first().click();
        const box = await dialog(page).boundingBox();
        expect(box!.width).toBeLessThanOrEqual(vp.width);
      }
    });
  }
});
