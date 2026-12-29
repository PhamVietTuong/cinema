import fs from 'node:fs';
import { expect, request as pwRequest, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { API_URL, SESSION } from './helpers';

// Helpers shared by the admin- specs only (the app-agnostic ones live in helpers.ts / data.ts).
// Pattern of every CinemaAdmin list page: header toolbar "Add" button, filter form bound to formcontrolnames,
// ngx-datatable grid (`.ad-desktop-only`) or a card list (`.ad-mobile-only`, <= 768px), MatDialog for create/edit,
// a confirm dialog for delete, a toast (`app-snackbar .success|.error`) after every write.

/** Admin JWT from the session saved by global-setup (storageState keeps it in localStorage). */
export function adminToken(): string {
  const state = JSON.parse(fs.readFileSync(SESSION.admin, 'utf8'));
  for (const origin of state.origins ?? []) {
    for (const item of origin.localStorage ?? []) {
      if (item.name === 'cinema_token') {
        return item.value as string;
      }
    }
  }
  throw new Error('No admin token in the saved session');
}

const auth = () => ({ Authorization: `Bearer ${adminToken()}` });

/** Calls `/api/Cinema/<action>` as the admin (set-up / clean-up / read-back; the UI is the thing under test). */
export async function adminApi(
  request: APIRequestContext,
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  action: string,
  options: { query?: Record<string, string>; data?: unknown } = {},
) {
  const qs = options.query ? '?' + new URLSearchParams(options.query).toString() : '';
  return request.fetch(action.startsWith('/') ? `${API_URL}${action}${qs}` : `${API_URL}/api/Cinema/${action}${qs}`, {
    method,
    headers: auth(),
    data: options.data as never,
  });
}

/** One page of a list endpoint with the given filters (the same shape the screens send). */
export async function adminList<T = Record<string, any>>(
  request: APIRequestContext,
  action: string,
  filters: Record<string, string> = {},
  pageSize = 50,
): Promise<T[]> {
  const res = await adminApi(request, 'POST', action, { data: { pageIndex: 1, pageSize, filters } });
  expect(res.status(), `${action} should answer 200`).toBe(200);
  const body = await res.json();
  return (body.results ?? body) as T[];
}

/**
 * Deletes every record whose `field` starts with `prefix`, through the real list + delete endpoints.
 * Used by afterAll hooks so a failed run never leaves `e2e-` rows behind.
 */
export async function purge(
  request: APIRequestContext,
  listAction: string,
  deleteAction: string,
  field: string,
  prefix: string,
  filterKey = field,
  extraQuery: Record<string, string> = {},
): Promise<number> {
  const rows = await adminList<Record<string, any>>(request, listAction, { [filterKey]: prefix });
  let deleted = 0;
  for (const r of rows) {
    if (typeof r[field] === 'string' && r[field].startsWith(prefix)) {
      const res = await adminApi(request, 'DELETE', deleteAction, { query: { id: r.id, ...extraQuery } });
      if (res.ok()) {
        deleted++;
      }
    }
  }
  return deleted;
}

export const toast = (page: Page, kind: 'success' | 'error'): Locator => page.locator(`app-snackbar .${kind}, .toast-${kind}`).last(); // NgRx toast (app-snackbar) or the ToastService (.toast-*)

/** The open Material dialog. */
export const dialog = (page: Page): Locator => page.locator('mat-dialog-container').last();

/** Header toolbar's primary button ("Add"). */
export async function clickAdd(page: Page): Promise<void> {
  await page.locator('.ad-page-header .ad-toolbar button').first().click();
  await expect(dialog(page)).toBeVisible();
  // Wait for the open animation to finish before typing: a dialog still opening has been seen to lose the first values typed
  // into it (the banner dialog saved with an empty image URL in about one full run in four). No-op once it is open.
  await expect(dialog(page)).not.toHaveClass(/mdc-dialog--opening/);
}

/** Fill a text/number/date input of the page or of the open dialog by `formcontrolname`. */
export async function fill(scope: Page | Locator, control: string, value: string | number): Promise<void> {
  await scope.locator(`[formcontrolname="${control}"]`).first().fill(String(value));
}

/** Submit the open dialog and wait for it to close (success path). */
export async function saveDialog(page: Page): Promise<void> {
  await dialog(page).locator('button[type="submit"]').click();
  await expect(page.locator('mat-dialog-container')).toHaveCount(0);
}

/** Pick an option of a mat-select inside `scope` by its `formcontrolname`. `option` is a text or RegExp, or an index. */
export async function selectOption(page: Page, scope: Locator, control: string, option: string | RegExp | number): Promise<void> {
  await scope.locator(`mat-select[formcontrolname="${control}"]`).click();
  const panel = page.locator('.mat-mdc-select-panel');
  await expect(panel).toBeVisible();
  const options = panel.locator('mat-option');
  if (typeof option === 'number') {
    await options.nth(option).click();
  } else {
    await options.filter({ hasText: option }).first().click();
  }
  await expect(panel).toHaveCount(0);
}

/** Desktop grid row (the `.ad-desktop-only` table) containing `text`. */
export const gridRow = (page: Page, text: string | RegExp): Locator =>
  page.locator('.ad-desktop-only .datatable-body-row, .ad-desktop-only table.ad-table tbody tr').filter({ hasText: text });

/** Mobile card (the `.ad-mobile-only` list) containing `text`. */
export const mobileCard = (page: Page, text: string | RegExp): Locator =>
  page.locator('.ad-mobile-only .ad-mobile-card').filter({ hasText: text });

/** Icon button (`mat-icon` ligature name, e.g. 'edit', 'delete') inside a row/card. */
export const iconButton = (scope: Locator, icon: string): Locator =>
  scope.locator('button').filter({ has: scope.page().locator(`mat-icon:text-is("${icon}")`) }).first();

/** Confirm the generic confirm dialog (delete etc.). */
export async function confirmDialog(page: Page): Promise<void> {
  const dlg = dialog(page);
  await expect(dlg).toBeVisible();
  await dlg.locator('button[color="primary"]').click();
  await expect(page.locator('mat-dialog-container')).toHaveCount(0);
}

/** Types into a filter control of the page and waits for the (debounced) list reload. */
export async function filterBy(page: Page, listAction: string, control: string, value: string): Promise<void> {
  const reload = page.waitForResponse((r) => r.url().includes(`/${listAction}`) && r.request().method() === 'POST');
  await page.locator(`.ad-filter-card [formcontrolname="${control}"]`).first().fill(value);
  await reload;
}

/** True when the document is wider than the viewport (page-level horizontal scroll). */
export async function hasHorizontalScroll(page: Page): Promise<boolean> {
  return page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
}

export const VIEWPORTS = [
  { name: 'phone-360', width: 360, height: 740 },
  { name: 'tablet-small-768', width: 768, height: 1024 },
  { name: 'tablet-1024', width: 1024, height: 768 },
] as const;

/** A tiny valid PNG on disk is not needed: Playwright can upload an in-memory buffer. */
export const PNG_1PX = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

/**
 * Asserts a list page's responsive contract at one viewport: no page-level horizontal scroll and, per the
 * `.ad-desktop-only` / `.ad-mobile-only` pattern, grid above 768px, card list at or below it.
 */
export async function expectListLayout(page: Page, route: string, vp: { width: number; height: number }): Promise<void> {
  await page.setViewportSize({ width: vp.width, height: vp.height });
  await page.goto(route);
  await expect(page.locator('.ad-page-header h1').first()).toBeVisible();
  await page.waitForLoadState('networkidle');
  expect(await hasHorizontalScroll(page), `page-level horizontal scroll at ${vp.width}px`).toBe(false);
  if (vp.width <= 768) {
    await expect(page.locator('.ad-desktop-only').first()).toBeHidden();
    await expect(page.locator('.ad-mobile-only').first()).toBeVisible();
    // touch targets >= 44px on <= 768px (header "add" button and the first card's actions)
    const add = page.locator('.ad-page-header .ad-toolbar button').first();
    if (await add.count()) {
      expect((await add.boundingBox())?.height ?? 0, 'toolbar button height').toBeGreaterThanOrEqual(43.5);
    }
  } else {
    await expect(page.locator('.ad-desktop-only').first()).toBeVisible();
    await expect(page.locator('.ad-mobile-only').first()).toBeHidden();
  }
}

// ───────────────────── theater tabs ─────────────────────

export const FIXTURE_THEATER = 'e2e-fixture-theater';

/**
 * The one theater all `admin-theater-*` tab specs work in. Theaters can only be deactivated (never deleted) through
 * the API and there is no reactivate call, so instead of leaving one dead theater per spec per run, the suite keeps a
 * single, stable `e2e-fixture-theater` (found by name, created through the real API the first time) and every spec
 * creates and removes its OWN children (rooms, prices, categories...) inside it. It has no rooms/showtimes of its own.
 * A spec whose children cannot be removed (e.g. food items that carry stock ledger rows) passes its own `name` so the
 * leftovers stay out of the shared theater (see `admin-food-stock.spec.ts`).
 */
export async function ensureFixtureTheater(request: APIRequestContext, name: string = FIXTURE_THEATER): Promise<{ id: string; name: string }> {
  const found = (await adminList<any>(request, 'GetTheaters', { name })).find((t) => t.name === name);
  if (found) {
    return { id: found.id, name: found.name };
  }
  const res = await adminApi(request, 'POST', 'CreateTheater', {
    data: { name, address: '1 E2E Street', city: 'E2E City', maxSeatsPerBooking: 10 },
  });
  expect(res.status(), await res.text()).toBe(200);
  const t = await res.json();
  return { id: t.id, name: t.name };
}

/** Opens /theaters/:id on one of the tabs (0 rooms, 1 room types, 2 seat types, 3 food, 4 combos, 5 time slots,
 *  6 ticket prices, 7 patron categories, 8 loyalty, 9 staff) and returns the active tab body. */
/** FoodAndDrink.Kind, as Cinema.Data.Enums.ProductKind numbers them. Never renumbered. */
export const KIND = { food: 0, drink: 1, combo: 2, merchandise: 3 } as const;

/**
 * Tab order of /theaters/:id, as theater-detail.component.html declares it. Named rather than spelled as a
 * number at each call site: inserting one tab used to shift every index after it and break unrelated specs.
 */
export const THEATER_TAB = {
  rooms: 0,
  roomTypes: 1,
  seatTypes: 2,
  food: 3,
  merchandise: 4,
  combos: 5,
  timeSlots: 6,
  ticketPrices: 7,
  patronCategories: 8,
  loyalty: 9,
  staff: 10,
} as const;

export async function openTheaterTab(page: Page, theaterId: string, tabIndex: number): Promise<Locator> {
  await page.goto(`/theaters/${theaterId}`);
  await expect(page.locator('.ad-page-header h1')).toBeVisible({ timeout: 20_000 });
  await page.locator('[role="tab"]').nth(tabIndex).click();
  const body = page.locator('.mat-mdc-tab-body-active');
  await expect(body).toBeVisible();
  return body;
}

/** The "add" button of the active theater tab (toolbar class differs between rooms and the other tabs). */
export async function tabAdd(page: Page, body: Locator): Promise<void> {
  await body.locator('.tab-toolbar button, .rooms-toolbar button').first().click();
  await expect(dialog(page)).toBeVisible();
}

export const cancelText = /cancel|hủy/i;
/** Close the open dialog through its Cancel button. */
export async function cancelDialog(page: Page): Promise<void> {
  await dialog(page).locator('button').filter({ hasText: cancelText }).first().click();
  await expect(page.locator('mat-dialog-container')).toHaveCount(0);
}

/** Responsive contract of a theater tab: no page-level horizontal scroll, grid above 768px, cards at or below it. */
export async function expectTabLayout(page: Page, vp: { width: number }): Promise<void> {
  await page.waitForLoadState('networkidle');
  expect(await hasHorizontalScroll(page), `page-level horizontal scroll at ${vp.width}px`).toBe(false);
  const body = page.locator('.mat-mdc-tab-body-active');
  if (vp.width <= 768) {
    await expect(body.locator('.ad-desktop-only').first()).toBeHidden();
    await expect(body.locator('.ad-mobile-only').first()).toBeVisible();
    const add = await body.locator('.tab-toolbar button, .rooms-toolbar button').first().boundingBox();
    expect(add?.height ?? 0, 'add button touch target').toBeGreaterThanOrEqual(43.5);
  } else {
    await expect(body.locator('.ad-desktop-only').first()).toBeVisible();
    await expect(body.locator('.ad-mobile-only').first()).toBeHidden();
  }
}

/**
 * A request context whose baseURL is the API. `tests/data.ts` logs in through a relative `/api/Identity/Login`, which
 * only works when the context's baseURL is the API; admin specs run with baseURL = the Admin app, so they hand data.ts
 * this context instead of the `request` fixture. Dispose it in afterAll.
 */
export async function apiContext(): Promise<APIRequestContext> {
  return pwRequest.newContext({ baseURL: API_URL, ignoreHTTPSErrors: true });
}
