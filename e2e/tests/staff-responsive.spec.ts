import { test, expect, type Page } from './fixtures';
import { SESSION, STAFF_URL, blockExternalMedia } from './helpers';
import {
  IncidentCategory, IncidentSeverity, STAFF_THEATER_SESSION, adminAuth, ensureStaffTheaterSession, expectNoHorizontalScroll, forceEnglish, post, presetTheater,
  resolveIncidentsByPrefix, staffUser,
} from './staff-helpers';

// CinemaStaff: responsive layout (features.md "Responsive CinemaStaff", AGENTS.md responsive rule).
// Every staff route at phone 360, small tablet 768 and tablet 1024: no page-level horizontal scroll; at <=768 the touch targets
// of the primary controls are >= 44px; the list pages (incidents, audit log) swap the table for the card list at <=768 and
// show the table above it, and the POS stacks its two panes on phones.
//
// Data: one incident (resolved in afterAll) so the incident list has a row to render as table/card. Nothing else is created.

test.use({ baseURL: STAFF_URL });

const PREFIX = 'e2e-incident-resp';
const WIDTHS = [360, 768, 1024] as const;
const ROUTES = ['/home', '/profile', '/gate', '/pos', '/schedule', '/incidents', '/reports', '/audit-log'];
let theaterId: string;

test.beforeAll(async ({ request }) => {
  await ensureStaffTheaterSession();
  theaterId = staffUser().theaterId as string;
  const res = await post(request, adminAuth(), 'ReportIncident', { theaterId, category: IncidentCategory.Other, severity: IncidentSeverity.Low, title: `${PREFIX}-${Date.now()}` });
  expect(res.status).toBe(200);
});

test.afterAll(async ({ request }) => {
  await resolveIncidentsByPrefix(request, theaterId, PREFIX);
});

async function prepare(page: Page, width: number): Promise<void> {
  await blockExternalMedia(page);
  await forceEnglish(page);
  await presetTheater(page, theaterId);
  await page.setViewportSize({ width, height: 800 });
}

/** Visible interactive controls of the page content whose height is under 44px (icon-only inner buttons of a larger target excluded). */
async function smallTargets(page: Page, scope: string): Promise<string[]> {
  return page.evaluate((selector) => {
    const bad: string[] = [];
    for (const el of Array.from(document.querySelectorAll(`${selector} button, ${selector} a[href], ${selector} select, ${selector} input:not([type="hidden"]):not([type="checkbox"])`))) {
      // The tappable control of a text field is its whole outline (the native <input> inside it is a small caret target).
      const target = el.closest('.mat-mdc-text-field-wrapper') ?? el;
      const box = target.getBoundingClientRect();
      const style = getComputedStyle(el);
      if (box.width === 0 || box.height === 0 || style.visibility === 'hidden' || style.display === 'none') {
        continue;
      }
      if (box.height < 43.5) {
        bad.push(`${el.tagName.toLowerCase()}.${(el as HTMLElement).className.toString().split(' ')[0]} "${(el.textContent ?? '').trim().slice(0, 20)}" ${Math.round(box.width)}x${Math.round(box.height)}`);
      }
    }
    return bad;
  }, scope);
}

for (const width of WIDTHS) {
  test.describe(`CinemaStaff: responsive at ${width}px (Admin)`, () => {
    test.use({ storageState: SESSION.staff });

    for (const route of ROUTES) {
      test(`${route} has no page-level horizontal scroll`, async ({ page }) => {
        await prepare(page, width);
        await page.goto(route);
        await page.waitForLoadState('networkidle');
        await expect(page.locator('h1.ad-h1, .home-card').first()).toBeVisible({ timeout: 15_000 });
        await expectNoHorizontalScroll(page, `${route} @${width}`);
      });
    }
  });
}

test.describe('CinemaStaff: responsive as theater staff', () => {
  test.use({ storageState: STAFF_THEATER_SESSION });

  for (const width of WIDTHS) {
    for (const route of ['/home', '/gate', '/pos', '/schedule', '/incidents']) {
      test(`${route} @${width} has no horizontal scroll for theater staff`, async ({ page }) => {
        await prepare(page, width);
        await page.goto(route);
        await page.waitForLoadState('networkidle');
        await expectNoHorizontalScroll(page, `${route} @${width}`);
      });
    }
  }
});

test.describe('CinemaStaff: list pages swap table and cards, touch targets', () => {
  test.use({ storageState: SESSION.staff });

  for (const route of ['/incidents', '/audit-log']) {
    test(`${route}: table at 1024, card list at 768 and 360`, async ({ page }) => {
      await prepare(page, 1024);
      await page.goto(route);
      await expect(page.locator('.ad-desktop-only table').first()).toBeVisible();
      await expect(page.locator('.ad-mobile-only').first()).toBeHidden();
      for (const width of [768, 360]) {
        await page.setViewportSize({ width, height: 800 });
        await expect(page.locator('.ad-desktop-only').first(), `table hidden at ${width}`).toBeHidden();
        await expect(page.locator('.ad-mobile-card').first(), `cards shown at ${width}`).toBeVisible();
        await expectNoHorizontalScroll(page, `${route} cards @${width}`);
      }
    });
  }

  test('incident cards are tappable (>= 44px) and open the detail page at 360', async ({ page }) => {
    await prepare(page, 360);
    await page.goto('/incidents');
    const card = page.locator('.ad-mobile-card', { hasText: PREFIX }).first();
    await expect(card).toBeVisible();
    expect((await card.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    await card.click();
    await expect(page).toHaveURL(/\/incidents\/[0-9a-f-]{36}$/);
    await expectNoHorizontalScroll(page, 'incident detail @360');
  });

  for (const width of [360, 768]) {
    for (const route of ['/incidents', '/reports', '/gate', '/pos', '/schedule']) {
      test(`primary controls of ${route} are >= 44px high at ${width}px`, async ({ page }) => {
        await prepare(page, width);
        await page.goto(route);
        await page.waitForLoadState('networkidle');
        // The shell's own controls (menu toggle, theater picker) plus the page's primary buttons and inputs.
        const bad = [...(await smallTargets(page, '.topbar')), ...(await smallTargets(page, 'main.content'))];
        expect(bad, `touch targets under 44px on ${route} @${width}`).toEqual([]);
      });
    }
  }

  test('the sidebar becomes an off-canvas menu on phones: the toggle is shown and opens the navigation', async ({ page }) => {
    await prepare(page, 360);
    await page.goto('/home');
    // Let the shell finish starting (session, theater picker, first requests): on a slow runner the shell re-rendered after the menu had
    // been opened and closed it again, so the link was gone by the time the test clicked it (seen on CI, never on a fast machine).
    await page.waitForLoadState('networkidle');
    const toggle = page.locator('.menu-toggle');
    const gate = page.locator('nav.nav a[href="/gate"]');
    await expect(toggle).toBeVisible();
    await expect(async () => {
      if (!(await gate.isVisible())) {
        await toggle.click();
      }
      await expect(gate).toBeVisible({ timeout: 2_000 });
      await gate.click({ timeout: 2_000 });
    }, 'the toggle opens the navigation and a link in it can be used').toPass({ timeout: 20_000 });
    await expect(page).toHaveURL(/\/gate$/);
  });

  test('the POS panes stack on a phone (payment below the cart) and sit side by side on a tablet', async ({ page }) => {
    await prepare(page, 360);
    await page.goto('/pos');
    const main = page.locator('.pos-main');
    const side = page.locator('.pos-side');
    await expect(main).toBeVisible();
    const phone = { main: await main.boundingBox(), side: await side.boundingBox() };
    expect((phone.side as { y: number }).y, 'payment is under the cart').toBeGreaterThan((phone.main as { y: number }).y);
    await page.setViewportSize({ width: 1024, height: 800 });
    const tablet = { main: await main.boundingBox(), side: await side.boundingBox() };
    expect((tablet.side as { x: number }).x, 'payment is beside the cart').toBeGreaterThan((tablet.main as { x: number }).x);
  });

  test('the topbar theater picker stays on screen at 360 (not pushing the avatar off)', async ({ page }) => {
    await prepare(page, 360);
    await page.goto('/home');
    const picker = await page.locator('.theater-picker mat-select').boundingBox();
    const avatar = await page.locator('.topbar .ad-avatar').boundingBox();
    expect((picker as { x: number; width: number }).x + (picker as { width: number }).width).toBeLessThanOrEqual(360);
    expect((avatar as { x: number; width: number }).x + (avatar as { width: number }).width).toBeLessThanOrEqual(360);
  });
});
