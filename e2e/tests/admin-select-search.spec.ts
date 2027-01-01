import type { Locator, Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { ADMIN_URL, SESSION, STAFF_URL, USER_URL, blockExternalMedia, dismissSplashBanner } from './helpers';
import { adminList, dialog, hasHorizontalScroll } from './admin-helpers';
import { forceEnglish } from './staff-helpers';

// Search box inside long dropdowns (`cl-select-search`, CinemaLib): every `mat-select` that lists data shows it from 8
// options on, and the options narrow down while the user types. It is one shared component, so the rules are proved on
// the admin invoice filter and the other apps only prove that it is wired.
// Rules proved: case- and accent-insensitive match, the value changes only on a pick, Enter picks the first match, a
// query without a match says so, the next opening starts with the full list, short lists have no box.
// Data: read-only (the seeded theaters). Leaves nothing behind.

const panel = (page: Page): Locator => page.locator('.mat-mdc-select-panel');
const box = (page: Page): Locator => panel(page).locator('cl-select-search input');
const shown = (page: Page): Locator => panel(page).locator('mat-option:visible');

/** The same folding the app does, written out here so the spec does not test the code with itself. */
const fold = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase();

test.beforeEach(async ({ page }) => {
  await blockExternalMedia(page);
});

test.describe('CinemaAdmin: search inside long dropdowns', () => {
  test.use({ baseURL: ADMIN_URL, storageState: SESSION.admin });

  const theaterSelect = (page: Page): Locator => page.locator('.ad-filter-card mat-select[formcontrolname="theaterId"]');

  test('typing without accents narrows the list, a pick filters the page, reopening shows everything', async ({ page, request }) => {
    const theaters = (await adminList<{ name: string }>(request, 'GetTheaters')).map((t) => t.name);
    const target = theaters.find((n) => fold(n) !== n.toLowerCase());
    test.skip(theaters.length < 8 || !target, 'Needs 8+ theaters, one with an accented name');
    const expected = theaters.filter((n) => fold(n).includes(fold(target!)));

    await page.goto('/invoices');
    await theaterSelect(page).click();
    await expect(box(page), 'the user can type at once').toBeFocused();
    await expect(shown(page)).toHaveCount(theaters.length + 1); // + "all theaters"

    // ── Search ──────
    await box(page).pressSequentially(fold(target!)); // real key presses: a space must not pick an option
    await expect(shown(page)).toHaveCount(expected.length);
    await expect(shown(page).first()).toContainText(expected[0]);

    // ── Pick: the list reloads with that theater ──────
    const reload = page.waitForRequest((r) => r.url().includes('GetInvoices') && !!r.postDataJSON()?.filters?.theaterId);
    await box(page).press('Enter');
    await reload;
    await expect(panel(page)).toHaveCount(0);
    await expect(theaterSelect(page)).toContainText(expected[0]);

    // ── Reopen: the last query is gone ──────
    await theaterSelect(page).click();
    await expect(box(page)).toHaveValue('');
    await expect(shown(page)).toHaveCount(theaters.length + 1);
  });

  test('no match says so and leaving keeps the old value', async ({ page }) => {
    await page.goto('/invoices');
    const before = (await theaterSelect(page).innerText()).trim();
    await theaterSelect(page).click();
    await box(page).fill('zzz-no-such-theater');
    await expect(shown(page)).toHaveCount(0);
    await expect(panel(page).locator('cl-select-search [role="status"]')).toHaveText(/\S/);
    await box(page).press('Enter');
    await expect(panel(page), 'Enter has nothing to pick').toBeVisible();
    await page.keyboard.press('Escape');
    await expect(panel(page)).toHaveCount(0);
    await expect(theaterSelect(page)).toHaveText(before);
  });

  test('arrow keys move one match at a time', async ({ page, request }) => {
    const names = (await adminList<{ name: string }>(request, 'GetTheaters')).map((t) => t.name).filter((n) => fold(n).includes('vincom'));
    test.skip(names.length < 3, 'Needs 3+ "Vincom" theaters');
    await page.goto('/invoices');
    await theaterSelect(page).click();
    await box(page).fill('vincom');
    await expect(shown(page)).toHaveCount(names.length);
    // Why: the panel sits inside the select in the DOM, and a key handled by both used to move two rows.
    await box(page).press('ArrowDown');
    await box(page).press('Enter');
    await expect(panel(page)).toHaveCount(0);
    await expect(theaterSelect(page)).toContainText(names[1]);
  });

  test('a short list (invoice status) has no search box', async ({ page }) => {
    await page.goto('/invoices');
    await page.locator('.ad-filter-card mat-select[formcontrolname="status"]').click();
    await expect(shown(page).first()).toBeVisible();
    await expect(box(page)).toHaveCount(0);
  });

  test('the movie filter loads its list after opening and still gets the box', async ({ page, request }) => {
    const movies = await adminList<{ title: string }>(request, 'GetMovies');
    test.skip(movies.length < 8, 'Needs 8+ movies');
    await page.goto('/showtimes');
    await page.locator('.ad-toolbar mat-select').first().click();
    await expect(box(page)).toBeVisible();
    await box(page).fill(fold(movies[0].title));
    await expect(shown(page).first()).toContainText(movies[0].title);
  });

  test('inside a dialog, a multiple select keeps the ticked options the search hides', async ({ page, request }) => {
    const genres = (await adminList<{ name: string }>(request, 'GetMovieTypes')).map((g) => g.name);
    test.skip(genres.length < 8, 'Needs 8+ genres');
    await page.goto('/movies');
    await page.locator('.ad-page-header button[mat-raised-button], .ad-page-header button.mat-mdc-raised-button').first().click();
    await dialog(page).locator('mat-select[formcontrolname="movieTypeIds"]').click();
    for (const name of [genres[0], genres[genres.length - 1]]) {
      await box(page).fill(fold(name));
      await shown(page).filter({ hasText: name }).first().click();
    }
    await page.keyboard.press('Escape');
    await expect(dialog(page).locator('.dlg-chip')).toHaveCount(2);
  });

  test('Enter without a match does not submit the dialog around the select', async ({ page, request }) => {
    const genres = await adminList(request, 'GetMovieTypes');
    test.skip(genres.length < 8, 'Needs 8+ genres');
    await page.goto('/movies');
    await page.locator('.ad-page-header button[mat-raised-button], .ad-page-header button.mat-mdc-raised-button').first().click();
    await dialog(page).locator('mat-select[formcontrolname="movieTypeIds"]').click();
    await box(page).fill('zzz');
    await box(page).press('Enter');
    await expect(panel(page)).toBeVisible();
    await expect(dialog(page).locator('form')).not.toHaveClass(/ng-submitted/);
  });

  for (const width of [360, 768, 1024]) {
    test(`fits at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.goto('/invoices');
      await theaterSelect(page).click();
      const input = (await box(page).boundingBox())!;
      expect(input.x).toBeGreaterThanOrEqual(0);
      expect(input.x + input.width).toBeLessThanOrEqual(width);
      if (width <= 768) {
        // Polled: the panel scales up while it opens, and a box measured then is a fraction of a pixel short.
        await expect.poll(async () => (await box(page).boundingBox())!.height, { message: 'touch target' }).toBeGreaterThanOrEqual(44);
      }
      // The box stays in view while the list scrolls under it.
      await shown(page).last().scrollIntoViewIfNeeded();
      await expect(box(page)).toBeInViewport();
      expect(await hasHorizontalScroll(page)).toBe(false);
    });
  }
});

test.describe('CinemaStaff: search in the topbar theater picker', () => {
  test.use({ baseURL: STAFF_URL, storageState: SESSION.staff });

  test('an Admin finds a theater by typing, on a phone too', async ({ page, request }) => {
    const theaters = await adminList<{ id: string; name: string }>(request, 'GetTheaters');
    test.skip(theaters.length < 8, 'Needs 8+ theaters');
    await forceEnglish(page);
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto('/home');
    await page.locator('.theater-picker mat-select').click();
    const target = theaters[theaters.length - 1];
    await box(page).fill(fold(target.name.replace(/^Cinema\s+/i, '')));
    const option = panel(page).locator(`mat-option[data-theater-id="${target.id}"]`);
    await expect(option).toBeVisible();
    const rect = (await option.boundingBox())!;
    expect(rect.x + rect.width, 'the panel stays on screen').toBeLessThanOrEqual(360);
    await option.click();
    await expect(page.getByText(`You are working at ${target.name}.`)).toBeVisible();
  });
});

test.describe('CinemaUser: search in the quick-booking bar', () => {
  test.use({ baseURL: USER_URL });

  test('the movie list narrows while typing', async ({ page }) => {
    await page.goto('/');
    await dismissSplashBanner(page);
    await page.locator('app-quick-booking mat-select').first().click();
    await expect(shown(page).first()).toBeVisible();
    const total = await shown(page).count();
    test.skip(total < 8, 'Needs 7+ movies now showing');
    const title = (await shown(page).last().innerText()).trim();
    await box(page).fill(fold(title));
    await expect(shown(page).filter({ hasText: title }).first()).toBeVisible();
    expect(await shown(page).count()).toBeLessThan(total);
  });
});
