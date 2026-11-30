import { expect } from './fixtures';
import { SESSION, USER_URL, blockExternalMedia, dismissSplashBanner, dropToken } from './helpers';
import { cleanupAll, createShowTime } from './data';
import { apiTest as test } from './user-support';

test.use({ baseURL: USER_URL });

// Seeded posters and theater images live on third-party hosts; never wait for them (see blockExternalMedia).
test.beforeEach(async ({ page }) => {
  await blockExternalMedia(page);
});

test.describe('CinemaUser: signed-in customer', () => {
  test.use({ storageState: SESSION.user });

  test('profile page opens', async ({ page }) => {
    await page.goto('/profile');
    await expect(page).toHaveURL(/\/profile/);
    await expect(page.locator('body')).toContainText(/\S/);
  });

  test('profile survives a reload (session persists)', async ({ page }) => {
    await page.goto('/profile');
    await page.reload();
    await expect(page).toHaveURL(/\/profile/);
  });

  test('booking seat map opens from a movie showtime', { tag: ['@BR-SEAT-01'] }, async ({ page, request }) => {
    // The dev DB holds no upcoming showtime, so this spec creates its own through the real admin API (tests/data.ts)
    // and removes it afterwards: no seed script and no leftover data. `request` talks to the API origin (apiTest).
    const showTime = await createShowTime(request);
    try {
      await page.goto(`/movies/${showTime.movieSlug}`);
      await dismissSplashBanner(page);
      // The movie page embeds the seat panel inline: pick a date that has a slot, then the slot.
      const slots = page.locator('button.time-slot');
      const dateTabs = page.locator('button.date-tab');
      await expect(dateTabs.first(), 'The movie page should show its date strip').toBeVisible({ timeout: 15_000 });
      for (let i = 0; i < (await dateTabs.count()); i++) {
        await dateTabs.nth(i).click();
        const hasSlot = await slots.first().waitFor({ state: 'visible', timeout: 2_000 }).then(() => true, () => false);
        if (hasSlot) {
          break;
        }
      }
      await expect(slots.first(), 'The movie page should list its upcoming showtime').toBeVisible();
      await slots.first().click();
      await expect(page.locator('cl-seat-map')).toBeVisible();
    } finally {
      await cleanupAll(request);
    }
  });

  test('removing the token sends the next protected visit to login', async ({ page }) => {
    await dropToken(page);
    await page.goto('/profile');
    await expect(page).toHaveURL(/\/auth\/login/);
  });
});
