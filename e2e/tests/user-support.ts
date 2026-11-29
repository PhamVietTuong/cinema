import { expect, type APIRequestContext, type Page } from '@playwright/test';
import { API_URL } from './helpers';

// Helpers shared by the user-* specs only (app-agnostic ones belong in helpers.ts, data set-up in data.ts).

/** The three widths the responsive rule names: phone, small tablet, tablet. */
export const VIEWPORTS = [
  { name: 'phone', width: 360, height: 740 },
  { name: 'small tablet', width: 768, height: 1024 },
  { name: 'tablet', width: 1024, height: 768 },
] as const;

/** No page-level horizontal scroll: the document must not be wider than the viewport (1px rounding allowed). */
export async function expectNoHorizontalScroll(page: Page, label: string): Promise<void> {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, `${label}: page-level horizontal scroll`).toBeLessThanOrEqual(1);
}

/** Runs `check` at every responsive width, after resizing, so a feature spec gets its responsive block in a few lines. */
export async function atEachViewport(page: Page, check: (vp: (typeof VIEWPORTS)[number]) => Promise<void>): Promise<void> {
  for (const vp of VIEWPORTS) {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await check(vp);
  }
}

/** Visible buttons/links shorter than 44px (touch target rule at <=768px). Returns a description of each offender. */
export async function smallTouchTargets(page: Page, scope = 'body'): Promise<string[]> {
  return page.evaluate((root) => {
    const out: string[] = [];
    const nodes = document.querySelectorAll(`${root} button, ${root} a[href], ${root} [role="button"]`);
    nodes.forEach((el) => {
      const r = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      const hidden = r.width === 0 || r.height === 0 || style.visibility === 'hidden' || style.display === 'none';
      // Inline text links inside a paragraph are exempt (inline exception); seat-map seats are a documented exception.
      const inlineText = style.display === 'inline' && !!el.closest('p, li, dd, span');
      const seat = !!el.closest('cl-seat-map, .google-btn-wrap'); // seat-map seats and Google's own widget (fixed 40px) are exempt
      if (!hidden && !inlineText && !seat && r.height < 43.5) {
        out.push(`${el.tagName.toLowerCase()}.${String((el as HTMLElement).className).split(' ')[0]} "${(el.textContent ?? '').trim().slice(0, 30)}" ${Math.round(r.width)}x${Math.round(r.height)}`);
      }
    });
    return out;
  }, scope);
}

/** A read-only POST to a public list endpoint of the Cinema controller, returning `results`. */
export async function postList<T>(request: APIRequestContext, action: string, body: object = { pageIndex: 1, pageSize: 100 }): Promise<T[]> {
  const res = await request.post(`${API_URL}/api/Cinema/${action}`, { data: body });
  expect(res.ok(), `${action} should answer`).toBeTruthy();
  return ((await res.json()).results ?? []) as T[];
}

// ───────────────────────────── booking flow (UI) ─────────────────────────────
import { type Locator } from '@playwright/test';
import { type ShowTimeFixture } from './data';

function ddmm(iso: string): string {
  const [, m, d] = /^\d{4}-(\d{2})-(\d{2})/.exec(iso)!;
  return `${d}/${m}`;
}

function hhmm(iso: string): string {
  return /T(\d{2}:\d{2})/.exec(iso)![1];
}

/**
 * Real customer path to the seat panel: movie detail page, the date tab of the showtime, the slot of the showtime
 * (matched by its title: date, time, theater, room, so two showtimes of one movie never get mixed up).
 */
export async function openShowTimePanel(page: Page, fx: ShowTimeFixture): Promise<void> {
  await page.goto(`/movies/${fx.movieSlug}`);
  const tab = page.locator('button.date-tab', { hasText: ddmm(fx.startTime) });
  // The detail page occasionally renders before the showtime list is loaded (seen once in a long run): retry once.
  if (!(await tab.isVisible().catch(() => false))) {
    await tab.waitFor({ state: 'visible', timeout: 10_000 }).catch(async () => {
      await page.reload();
    });
  }
  await expect(tab, 'the date strip lists the day of the showtime').toBeVisible({ timeout: 20_000 });
  await tab.dispatchEvent('click'); // the strip scrolls sideways: a far date can sit outside the viewport
  const slot = page.locator('button.time-slot').filter({ hasText: hhmm(fx.startTime) }).filter({ has: page.locator('.slot-time') });
  const exact = page.locator(`button.time-slot[title*="${fx.theaterName}"][title*="${fx.roomName}"]`).filter({ hasText: hhmm(fx.startTime) });
  const target = (await exact.count()) > 0 ? exact.first() : slot.first();
  await expect(target).toBeVisible();
  await target.dispatchEvent('click');
  await expect(page.locator('cl-seat-map')).toBeVisible({ timeout: 15_000 });
}

/** The ticket rows (one per patron category and seat kind) of the open seat panel. */
export function ticketRows(page: Page): Locator {
  return page.locator('.ticket-grid .option-card');
}

/** Adds `count` tickets in the first standard (single-seat) category that is not the double-seat row. */
export async function addTickets(page: Page, count: number, rowIndex = 0): Promise<void> {
  const row = ticketRows(page).nth(rowIndex);
  await expect(row).toBeVisible({ timeout: 15_000 });
  for (let i = 0; i < count; i++) {
    await row.locator('.option-qty button').nth(1).click();
  }
}

export const seatByLabel = (page: Page, label: string): Locator => page.locator(`cl-seat-map .seat[aria-label="${label}"]`);

/** Clicks the given seats on the seat map and waits until each shows as selected. */
export async function selectSeats(page: Page, labels: string[]): Promise<void> {
  for (const label of labels) {
    await seatByLabel(page, label).click();
    await expect(seatByLabel(page, label), `seat ${label} is selected`).toHaveClass(/selected/);
  }
}

import { test as baseTest } from './fixtures';

/**
 * `test` whose `request` fixture talks to the API origin. The user specs set `baseURL` to the app (:4202) for `page`,
 * but data.ts helpers (auth, createShowTime, ...) use relative API paths, so they need an API-based request context.
 */
export const apiTest = baseTest.extend({
  request: async ({ playwright }, use) => {
    const ctx = await playwright.request.newContext({ baseURL: API_URL });
    await use(ctx);
    await ctx.dispose();
  },
});
