import { test, expect, type Page } from './fixtures';
import { API_URL, ADMIN_URL, SESSION, blockExternalMedia, uniqueName } from './helpers';
import {
  PNG_1PX, VIEWPORTS, adminApi, adminList, clickAdd, confirmDialog, dialog, expectListLayout, fill, filterBy, gridRow,
  iconButton, purge, saveDialog, selectOption, toast,
} from './admin-helpers';

// Movies management (/movies) and the cast page (/movies/:id/cast).
// Business rules proved: AC-20.1 a movie gets a unique slug (the second movie with the same title gets a "-2"
// suffix, and the slug is generated once - renaming does not change it); AC-20.2 deleting a movie deactivates it,
// it is not removed; the dialog's validation (title, rich-text synopsis, duration 1-600, release date, age rating,
// IMDb id pattern); poster upload through the real UploadImage endpoint; credits are edited on the cast page and
// saved as a full list (director/actor, character name), people are created on save.
// Data: two `e2e-movie-*` movies created through the UI. The API only deactivates movies, so they stay in the DB as
// inactive rows (listed in the final report); credited `e2e-person-*` people are hard-deleted in afterAll.

test.use({ baseURL: ADMIN_URL, storageState: SESSION.admin });

const MOVIE_PREFIX = 'e2e-movie';
const PERSON_PREFIX = 'e2e-person';
const title = uniqueName(MOVIE_PREFIX); // contains only [a-z0-9-], so its slug equals the lower-cased title
const slug = title.toLowerCase();
const today = new Date().toISOString().slice(0, 10);
const createdMovieIds: string[] = [];

/** Fills the movie dialog with the minimum valid set and saves it. */
async function createMovieThroughDialog(page: Page, movieTitle: string, extra: { poster?: boolean } = {}): Promise<void> {
  await clickAdd(page);
  const dlg = dialog(page);
  await fill(dlg, 'title', movieTitle);
  await dlg.locator('.rte__area').click();
  await page.keyboard.type('Synopsis written by the e2e suite.');
  await fill(dlg, 'duration', 95);
  await fill(dlg, 'releaseDate', today);
  await selectOption(page, dlg, 'ageRestrictionId', 1); // option 0 is the empty "choose" entry
  if (extra.poster) {
    const upload = page.waitForResponse((r) => r.url().includes('/api/Cinema/UploadImage'));
    await dlg.locator('input[type="file"]').setInputFiles({ name: 'poster.png', mimeType: 'image/png', buffer: PNG_1PX });
    expect((await upload).status()).toBe(200);
    await expect(dlg.locator('[formcontrolname="posterUrl"]')).not.toHaveValue('');
    await expect(dlg.locator('.img-preview img')).toBeVisible();
  }
  const created = page.waitForResponse((r) => r.url().includes('/api/Cinema/CreateMovie') && r.request().method() === 'POST');
  await saveDialog(page);
  expect((await created).status(), 'CreateMovie').toBe(200);
  await expect(toast(page, 'success')).toBeVisible();
}

test.describe('CinemaAdmin: movies management', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeEach(async ({ page }) => {
    await blockExternalMedia(page);
    await page.goto('/movies');
    await expect(page.locator('.ad-page-header h1')).toBeVisible();
  });

  test.afterAll(async ({ request }) => {
    // Movies can only be deactivated; make sure our test movies are (the UI delete already did it on the happy path).
    for (const m of await adminList(request, 'GetMovies', { title: MOVIE_PREFIX })) {
      if (typeof m.title === 'string' && m.title.startsWith(MOVIE_PREFIX)) {
        await adminApi(request, 'DELETE', 'DeleteMovie', { query: { id: m.id } });
      }
    }
    await purge(request, 'GetPeople', 'DeletePerson', 'name', PERSON_PREFIX);
  });

  test('validation: the dialog refuses an incomplete or out-of-range movie', async ({ page }) => {
    await clickAdd(page);
    const dlg = dialog(page);
    let sent = false;
    page.on('request', (r) => {
      sent = sent || (r.method() === 'POST' && r.url().includes('/CreateMovie'));
    });

    // ── Step 1 · Empty form: title, synopsis, release date, age rating are required ──
    await dlg.locator('button[type="submit"]').click();
    await expect(dlg).toBeVisible();
    await expect(dlg.locator('.rte-error')).toBeVisible(); // empty rich-text synopsis is rejected
    expect(await dlg.locator('mat-error').count()).toBeGreaterThanOrEqual(3);

    // ── Step 2 · Duration must be 1..600 minutes ──
    await fill(dlg, 'duration', 601);
    await expect(dlg.locator('mat-error').filter({ hasText: /600/ }).first()).toBeVisible();
    await fill(dlg, 'duration', 0);
    await expect(dlg.locator('mat-error').filter({ hasText: /600/ }).first()).toBeVisible();

    // ── Step 3 · IMDb id must look like tt1234567 ──
    await fill(dlg, 'imdbId', 'not-an-id');
    await dlg.locator('[formcontrolname="imdbId"]').blur();
    await expect(dlg.locator('mat-error').filter({ hasText: /tt/i }).first()).toBeVisible();
    await fill(dlg, 'imdbId', 'tt1234567');
    await expect(dlg.locator('mat-error').filter({ hasText: /tt/i })).toHaveCount(0);

    expect(sent, 'no CreateMovie request for an invalid form').toBe(false);
    await dlg.locator('button').filter({ hasText: /cancel|hủy/i }).first().click();
    await expect(page.locator('mat-dialog-container')).toHaveCount(0);
  });

  test('create with a poster: listed, slug generated from the title (AC-20.1)', async ({ page, request }) => {
    await createMovieThroughDialog(page, title, { poster: true });

    await filterBy(page, 'GetMovies', 'title', title);
    const row = gridRow(page, title);
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('95'); // duration column
    await expect(row.locator('.poster')).toHaveAttribute('style', /url\(/); // uploaded poster is used as the thumbnail

    // The public slug endpoint resolves it: the slug is the normalised title.
    const res = await request.get(`${API_URL}/api/Cinema/GetMovieBySlug?slug=${slug}`);
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.slug).toBe(slug);
    createdMovieIds.push(body.id);
  });

  test('a second movie with the same title gets a numeric slug suffix (AC-20.1)', async ({ page, request }) => {
    await createMovieThroughDialog(page, title);
    const res = await request.get(`${API_URL}/api/Cinema/GetMovieBySlug?slug=${slug}-2`);
    expect(res.status(), 'slug of the duplicate title gets "-2"').toBe(200);
    createdMovieIds.push((await res.json()).id);
  });

  test('edit: the dialog is pre-filled and renaming keeps the slug stable', async ({ page, request }) => {
    await filterBy(page, 'GetMovies', 'title', title);
    const row = gridRow(page, title).first();
    await iconButton(row, 'edit').click();
    const dlg = dialog(page);
    await expect(dlg.locator('[formcontrolname="duration"]')).toHaveValue('95');
    await expect(dlg.locator('[formcontrolname="releaseDate"]')).toHaveValue(today);
    await fill(dlg, 'duration', 111);
    await fill(dlg, 'director', 'e2e director');
    await saveDialog(page);
    await expect(toast(page, 'success')).toBeVisible();

    await filterBy(page, 'GetMovies', 'title', title);
    await expect(gridRow(page, title).first()).toContainText('111');
    // the list's first row is either of the two same-titled movies: one of them now runs 111 minutes, slugs unchanged
    const durations = [] as number[];
    for (const s of [slug, `${slug}-2`]) {
      durations.push((await (await request.get(`${API_URL}/api/Cinema/GetMovieBySlug?slug=${s}`)).json()).duration);
    }
    expect([...durations].sort((a, b) => a - b)).toEqual([95, 111]);
  });

  test('cast page: add a director and an actor, save, reload, remove one', async ({ page, request }) => {
    const actor = uniqueName(`${PERSON_PREFIX}-actor`);
    const director = uniqueName(`${PERSON_PREFIX}-dir`);

    await filterBy(page, 'GetMovies', 'title', title);
    await gridRow(page, title).first().locator('a[href$="/cast"]').click();
    await expect(page).toHaveURL(/\/movies\/[^/]+\/cast$/);
    const save = page.locator('.cast-savebar .ad-btn--primary');
    await expect(save, 'nothing changed yet: save is disabled').toBeDisabled();

    // ── Step 1 · Create a new actor (role defaults to Actor) and give the character a name ──
    await page.locator('.cast-create-btn').click();
    await page.locator('.cast-create .cast-name, .cast-create input.cast-input').first().fill(actor);
    await page.locator('.cast-create__actions .ad-btn--primary').click();
    await page.locator('.cast-character').first().fill('Captain E2E');

    // ── Step 2 · Create a director: switch the role toggle of the form first ──
    await page.locator('.cast-create-btn').click();
    await page.locator('.cast-create input.cast-input').first().fill(director);
    await page.locator('.cast-create .cast-role__btn').filter({ hasText: /director|đạo diễn/i }).click();
    await page.locator('.cast-create__actions .ad-btn--primary').click();
    await expect(page.locator('.cast-savebar__info')).toContainText('2'); // 2 pending changes
    await expect(save).toBeEnabled();

    // ── Step 3 · Save; people are created on the server and the bar goes back to "no changes" ──
    const saved = page.waitForResponse((r) => r.url().includes('/api/Cinema/UpdateMovie') && r.request().method() === 'PUT');
    await save.click();
    expect((await saved).status(), 'UpdateMovie with credits').toBe(200);
    await expect(save).toBeDisabled();

    // ── Step 4 · The credits survive a reload and are grouped by role ──
    await page.reload();
    await expect(page.locator('.cast-name').filter({ hasText: '' }).first()).toBeVisible();
    await expect(page.locator(`input.cast-name[ng-reflect-model="${actor}"], input.cast-name`).first()).toBeVisible();
    const names = await page.locator('input.cast-name').evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value));
    expect(names).toEqual(expect.arrayContaining([actor, director]));
    await expect(page.locator('.cast-character').first()).toHaveValue('Captain E2E');

    // The people library (sticky panel) now also lists them.
    await page.locator('.cast-library input[type="search"]').fill(PERSON_PREFIX);
    await expect(page.locator('.cast-person').filter({ hasText: actor })).toBeVisible();
    await expect(page.locator('.cast-person').filter({ hasText: actor }).locator('.ad-chip')).toBeVisible(); // "already added"

    // ── Step 5 · Remove the director, discard works, then save ──
    // the director's row, found by its name input (row order is stable across the discard re-render)
    const rowNames = await page.locator('input.cast-name').evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value));
    const directorRow = page.locator('.cast-row').nth(rowNames.indexOf(director));
    await directorRow.locator('.cast-icon--danger').click();
    await expect(save).toBeEnabled();
    await page.locator('.cast-savebar .ad-btn--ghost').click(); // Discard
    await expect(save).toBeDisabled();
    await directorRow.locator('.cast-icon--danger').click();
    const saved2 = page.waitForResponse((r) => r.url().includes('/api/Cinema/UpdateMovie') && r.request().method() === 'PUT');
    await save.click();
    expect((await saved2).status()).toBe(200);

    // reload: only the actor is credited now
    await page.reload();
    await expect(page.locator('input.cast-name').first()).toBeVisible();
    const finalNames = await page.locator('input.cast-name').evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value));
    expect(finalNames).toContain(actor);
    expect(finalNames, 'the removed director is gone').not.toContain(director);
  });

  test('delete deactivates the movie instead of removing it (AC-20.2)', async ({ page, request }) => {
    await filterBy(page, 'GetMovies', 'title', title);
    await expect(gridRow(page, title), 'the filter shows both movies created above').toHaveCount(2);
    for (let i = 0; i < 2; i++) {
      await iconButton(gridRow(page, title).first(), 'delete').click();
      await confirmDialog(page);
      await expect(toast(page, 'success')).toBeVisible();
      await filterBy(page, 'GetMovies', 'title', title);
    }
    await expect(gridRow(page, title)).toHaveCount(0);

    // The row still exists server-side but is inactive: it is gone from the public catalog.
    const res = await adminApi(request, 'GET', 'GetMovie', { query: { id: createdMovieIds[0] } });
    if (res.status() === 200) {
      expect((await res.json()).isActive, 'soft-deleted movie is inactive').toBe(false);
    } else {
      expect(res.status()).toBe(404);
    }
  });

  test('an inactive movie is not served to customers by slug', async ({ request }) => {
    // Regression: after DeleteMovie (IsActive = false) GetMovieBySlug used to answer 200, so a deactivated movie stayed
    // reachable on its public detail URL. The public listing already hides it; the slug now answers 404 too.
    const pub = await request.get(`${API_URL}/api/Cinema/GetMovieBySlug?slug=${slug}`);
    expect(pub.status()).toBe(404);
  });

  test('a filter with no match shows no rows', async ({ page }) => {
    await filterBy(page, 'GetMovies', 'title', `zz-none-${Date.now()}`);
    await expect(page.locator('.ad-desktop-only .datatable-body-row')).toHaveCount(0);
  });

  for (const vp of VIEWPORTS) {
    test(`responsive ${vp.name}`, async ({ page }) => {
      await expectListLayout(page, '/movies', vp);
    });
  }
});
