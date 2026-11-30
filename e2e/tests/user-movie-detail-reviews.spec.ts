import { expect } from './fixtures';
import { ANONYMOUS, CUSTOMER, SESSION, USER_URL, blockExternalMedia, dismissSplashBanner } from './helpers';
import { auth, buyTicketsViaApi, call, callOk, cleanupAll, createShowTime, moveShowTimeIntoPast } from './data';
import { apiTest as test, atEachViewport, expectNoHorizontalScroll, postList } from './user-support';

// CinemaUser movie detail: hero, synopsis, showtime strip, cast, similar movies and the review area (rating, private
// review, comments, replies, edit/delete own). Rules proved (business-rules "Reviews"):
//   - watch gate: only a customer with a Paid ticket for a FINISHED showtime may rate/comment/reply; everybody else gets
//     a read-only UI ("watch first") and the API answers 403
//   - score 1-10 (400 outside), comment 1-2000 chars (400 otherwise), replies one level deep, own comment edit/delete,
//     deleting a comment removes its replies
// Data: a movie is "watched" when khach01 has a Paid ticket for a showtime that already finished. A fresh database has none, so the spec
// buys one ticket for a showtime it creates and edits that showtime into the past (and removes both afterwards); a movie khach01 never
// booked is the "not watched" case. Comments the spec posts are deleted through the UI/API. The 1-10
// rating cannot be deleted: the spec restores the previous score, and when there was none it leaves ONE rating of 8
// on one seeded movie (documented, minimal).
test.use({ baseURL: USER_URL, storageState: SESSION.user });

interface MovieRow { id: string; slug: string; title: string }
interface InvoiceRow { status: number; tickets: { movieTitle: string; showTime: string }[] }

let watched: MovieRow;
let notWatched: MovieRow;
let previousScore = 0;
const createdComments: string[] = [];

test.describe('CinemaUser: movie detail and reviews', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeAll(async ({ request }) => {
    const headers = await auth(request, CUSTOMER);
    const invoices: InvoiceRow[] = [];
    for (let pageIndex = 1; pageIndex <= 10; pageIndex++) {
      const res = await callOk<{ results: InvoiceRow[]; totalCount: number }>(request, 'POST', '/api/Payment/GetMyInvoices', { headers, data: { pageIndex, pageSize: 200 } });
      invoices.push(...res.results);
      if (invoices.length >= res.totalCount || res.results.length === 0) {
        break;
      }
    }
    const watchedTitles = new Set(invoices.filter((i) => i.status === 1).flatMap((i) => i.tickets.filter((t) => new Date(t.showTime).getTime() < Date.now()).map((t) => t.movieTitle)));
    const movies: MovieRow[] = [];
    for (let pageIndex = 1; pageIndex <= 10; pageIndex++) {
      const batch = await postList<MovieRow>(request, 'GetMovies', { pageIndex, pageSize: 100 });
      movies.push(...batch);
      if (batch.length < 100) {
        break;
      }
    }
    let w = movies.find((m) => watchedTitles.has(m.title));
    if (!w) {
      const made = await createShowTime(request, { maxMinAge: 12 });
      await buyTicketsViaApi(request, { showTimeId: made.showTimeId, roomId: made.roomId, seatCount: 1 });
      const moved = await moveShowTimeIntoPast(request, made, { endedByNow: true, minutesAgo: 5 });
      expect(moved.response.status(), await moved.response.text()).toBe(200);
      watchedTitles.add(made.movieTitle);
      w = movies.find((m) => m.id === made.movieId);
    }
    const nw = movies.find((m) => !invoices.some((i) => i.tickets.some((t) => t.movieTitle === m.title)));
    if (!w || !nw) {
      test.info().annotations.push({ type: 'debug', description: JSON.stringify(invoices.slice(0, 2)) });
      throw new Error(`khach01 needs a watched movie and an unwatched one: invoices ${invoices.length}, paid ${invoices.filter((i) => i.status === 1).length}, watched titles ${watchedTitles.size}, movies ${movies.length}, w=${!!w}, nw=${!!nw}`);
    }
    watched = w;
    notWatched = nw;
    const detail = await callOk<{ myRating?: number }>(request, 'GET', '/api/Cinema/GetMovieBySlug', { headers, params: { slug: watched.slug } });
    previousScore = detail.myRating ?? 0;
  });

  test.afterAll(async ({ request }) => {
    const headers = await auth(request, CUSTOMER);
    for (const id of createdComments) {
      await call(request, 'DELETE', '/api/Cinema/DeleteOwnComment', { headers, params: { commentId: id } }); // 404 when the test already deleted it
    }
    if (previousScore > 0) {
      await call(request, 'POST', '/api/Cinema/RateMovie', { headers, params: { movieId: watched.id }, data: { score: previousScore, review: '' } });
    }
  });

  test.beforeEach(async ({ page }) => {
    await blockExternalMedia(page);
  });

  test('detail page shows hero, synopsis, showtimes block, cast and facts', async ({ page }) => {
    await page.goto(`/movies/${watched.slug}`);
    await dismissSplashBanner(page);
    await expect(page.locator('h1.hero-title')).toHaveText(watched.title);
    await expect(page.locator('.md-rich')).toBeVisible();
    await expect(page.locator('#showtimes')).toBeVisible();
    await expect(page.locator('.md-facts')).toContainText(/\S/);
    await expect(page.locator('.score-stars .score-star')).toHaveCount(10);
  });

  test('an unknown slug shows the not-found state with a way back', async ({ page }) => {
    await page.goto('/movies/this-movie-does-not-exist-e2e');
    await dismissSplashBanner(page);
    await expect(page.locator('.not-found')).toBeVisible({ timeout: 15_000 });
    await page.locator('.not-found a').click();
    await expect(page).toHaveURL(/\/movies$/);
  });

  test('legacy /movies/:id/:slug links redirect to /movies/:id', async ({ page }) => {
    await page.goto(`/movies/${watched.id}/some-old-title-slug`);
    await dismissSplashBanner(page);
    await expect(page).toHaveURL(new RegExp(`/movies/(${watched.id}|${watched.slug})$`));
    await expect(page.locator('h1.hero-title')).toHaveText(watched.title);
  });

  test('a customer without a ticket sees a read-only review area, and the API answers 403', { tag: ['@BR-REVIEW-01'] }, async ({ page, request }) => {
    // ── Step 1 · UI is read-only ────────────────────────────────────────────
    await page.goto(`/movies/${notWatched.slug}`);
    await dismissSplashBanner(page);
    await expect(page.locator('.comment-input').first()).toHaveAttribute('readonly', '');
    await expect(page.locator('.composer-hint')).toBeVisible();
    await expect(page.locator('.review-card'), 'no private review box without a ticket').toHaveCount(0);
    await expect(page.locator('.score-star').first(), 'stars are disabled').toBeDisabled();

    // ── Step 2 · The server enforces it, not only the UI ────────────────────
    const headers = await auth(request, CUSTOMER);
    const rate = await call(request, 'POST', '/api/Cinema/RateMovie', { headers, params: { movieId: notWatched.id }, data: { score: 8, review: '' } });
    expect(rate.status(), 'rating without a watched ticket').toBe(403);
    const comment = await call(request, 'POST', '/api/Cinema/AddComment', { headers, params: { movieId: notWatched.id }, data: { content: 'e2e should not be stored' } });
    expect(comment.status(), 'commenting without a watched ticket').toBe(403);
  });

  test.describe('anonymous visitor', () => {
    test.use({ storageState: ANONYMOUS });

    test('sees comments read-only with a login prompt; a star click goes to login', { tag: ['@BR-REVIEW-01'] }, async ({ page }) => {
      await page.goto(`/movies/${watched.slug}`);
      await dismissSplashBanner(page);
      await expect(page.locator('.comment-input').first()).toHaveAttribute('readonly', '');
      await expect(page.locator('.composer-actions a[href*="/auth/login"]')).toBeVisible();
      await page.locator('.score-star').nth(4).click();
      await expect(page).toHaveURL(/\/auth\/login/);
    });
  });

  test('watched customer: star rating, private review, comment, reply, edit and delete', { tag: ['@BR-REVIEW-02', '@BR-REVIEW-03'] }, async ({ page, request }) => {
    test.setTimeout(90_000);
    await page.goto(`/movies/${watched.slug}`);
    await dismissSplashBanner(page);
    await expect(page.locator('.review-card'), 'the watched customer may review').toBeVisible({ timeout: 15_000 });

    // ── Step 1 · Star rating (score 8) is saved ─────────────────────────────
    const rated = page.waitForResponse((r) => r.url().includes('/api/Cinema/RateMovie') && r.request().method() === 'POST');
    await page.locator('.score-star').nth(7).click();
    expect((await rated).status()).toBe(204);
    await expect(page.locator('.review-score')).toContainText('8');

    // ── Step 2 · Private review text is saved and read back after a reload ──
    const note = `e2e private review ${Date.now()}`;
    await page.locator('.review-input').fill(note);
    const saved = page.waitForResponse((r) => r.url().includes('/api/Cinema/RateMovie'));
    await page.locator('.review-card .composer-btn').click();
    expect((await saved).status()).toBe(204);
    // The saved text is read back from the API after a reload; retry the reload briefly in case the detail call raced the save.
    await expect(async () => {
      await page.reload();
      await expect(page.locator('.review-input')).toHaveValue(note, { timeout: 5_000 });
    }).toPass({ timeout: 30_000 });
    // Why: "a star click keeps the saved review": clicking another star must not wipe the text.
    const again = page.waitForResponse((r) => r.url().includes('/api/Cinema/RateMovie'));
    await page.locator('.score-star').nth(8).click();
    await again;
    // The saved text is read back from the API after a reload; retry the reload briefly in case the detail call raced the save.
    await expect(async () => {
      await page.reload();
      await expect(page.locator('.review-input')).toHaveValue(note, { timeout: 5_000 });
    }).toPass({ timeout: 30_000 });

    // ── Step 3 · Public comment ─────────────────────────────────────────────
    const text = `e2e comment ${Date.now()}`;
    await page.locator('.comment-composer .comment-input').fill(text);
    const posted = page.waitForResponse((r) => r.url().includes('/api/Cinema/AddComment'));
    await page.locator('.comment-composer .composer-btn').click();
    const body = await (await posted).json();
    createdComments.push(body.id);
    const mine = page.locator(`[data-comment-id="${body.id}"]`);
    await expect(mine.locator('.comment-text')).toHaveText(text);
    await expect(mine.locator('.comment-mine'), 'my comment is marked as mine').toBeVisible();

    // ── Step 4 · Reply (one level deep) ─────────────────────────────────────
    await mine.locator('.comment-link', { hasText: /trả lời|reply/i }).click();
    const replyText = `e2e reply ${Date.now()}`;
    await page.locator('.reply-form .comment-input').fill(replyText);
    const replied = page.waitForResponse((r) => r.url().includes('/api/Cinema/AddComment'));
    await page.locator('.reply-form .composer-btn').click();
    const reply = await (await replied).json();
    createdComments.push(reply.id);
    const replyCard = page.locator(`[data-comment-id="${reply.id}"]`);
    await expect(replyCard.locator('.comment-text')).toHaveText(replyText);
    await expect(replyCard.locator('.comment-link', { hasText: /trả lời|reply/i }), 'no reply to a reply: replies are one level deep').toHaveCount(0);

    // ── Step 5 · Edit own comment ───────────────────────────────────────────
    await mine.locator('.comment-link', { hasText: /sửa|edit/i }).click();
    const edited = `${text} (edited)`;
    await mine.locator('.comment-input').fill(edited);
    const updated = page.waitForResponse((r) => r.url().includes('/api/Cinema/UpdateOwnComment'));
    await mine.locator('.composer-btn').click();
    expect((await updated).ok()).toBeTruthy();
    await expect(mine.locator('.comment-text')).toHaveText(edited);

    // ── Step 6 · Delete own comment: its reply goes with it ─────────────────
    await mine.locator('.comment-link--danger').click();
    const deleted = page.waitForResponse((r) => r.url().includes('/api/Cinema/DeleteOwnComment'));
    await page.locator('mat-dialog-container button', { hasText: /xóa|delete/i }).last().click();
    expect((await deleted).ok()).toBeTruthy();
    await expect(page.locator(`[data-comment-id="${body.id}"]`)).toHaveCount(0);
    await expect(page.locator(`[data-comment-id="${reply.id}"]`), 'deleting a comment removes its replies').toHaveCount(0);

    // restore the rating the customer had before (or leave 8 when there was none: a rating cannot be deleted)
    if (previousScore > 0) {
      await call(request, 'POST', '/api/Cinema/RateMovie', { headers: await auth(request, CUSTOMER), params: { movieId: watched.id }, data: { score: previousScore, review: '' } });
    }
  });

  test('comment boundaries and rating range are enforced by the API', { tag: ['@BR-REVIEW-02'] }, async ({ request }) => {
    const headers = await auth(request, CUSTOMER);
    const add = (content: string) => call(request, 'POST', '/api/Cinema/AddComment', { headers, params: { movieId: watched.id }, data: { content } });
    expect((await add('')).status(), 'blank comment').toBe(400);
    expect((await add('   ')).status(), 'whitespace-only comment').toBe(400);
    expect((await add('x'.repeat(2001))).status(), '2001 characters').toBe(400);
    const ok = await add('x'.repeat(2000));
    expect(ok.status(), '2000 characters is accepted').toBe(200);
    createdComments.push((await ok.json()).id);
    for (const score of [0, 11, -1]) {
      const res = await call(request, 'POST', '/api/Cinema/RateMovie', { headers, params: { movieId: watched.id }, data: { score, review: '' } });
      expect(res.status(), `score ${score}`).toBe(400);
    }
    const bad = await call(request, 'POST', '/api/Cinema/AddComment', {
      headers, params: { movieId: watched.id }, data: { content: 'e2e orphan reply', parentId: '00000000-0000-0000-0000-00000000dead' },
    });
    expect(bad.status(), 'a reply whose parent does not exist').toBe(400);
  });

  test('a reply to a reply is refused and nobody else may edit or delete my comment', { tag: ['@BR-REVIEW-03'] }, async ({ request }) => {
    const headers = await auth(request, CUSTOMER);
    const top = await callOk<{ id: string }>(request, 'POST', '/api/Cinema/AddComment', { headers, params: { movieId: watched.id }, data: { content: 'e2e top' } });
    createdComments.push(top.id);
    const reply = await callOk<{ id: string }>(request, 'POST', '/api/Cinema/AddComment', { headers, params: { movieId: watched.id }, data: { content: 'e2e reply', parentId: top.id } });
    createdComments.push(reply.id);
    const nested = await call(request, 'POST', '/api/Cinema/AddComment', { headers, params: { movieId: watched.id }, data: { content: 'e2e nested', parentId: reply.id } });
    expect(nested.status(), 'replies are one level deep').toBe(400);
    const other = await auth(request, { email: 'admin@cinema.vn', password: process.env.E2E_ADMIN_PASSWORD ?? 'Admin@123' });
    const edit = await call(request, 'PUT', '/api/Cinema/UpdateOwnComment', { headers: other, params: { commentId: top.id }, data: { content: 'hijack' } });
    expect(edit.status(), "editing someone else's comment").toBe(403);
    const del = await call(request, 'DELETE', '/api/Cinema/DeleteOwnComment', { headers: other, params: { commentId: top.id } });
    expect(del.status(), "deleting someone else's comment").toBe(403);
  });

  test('responsive: detail page has no horizontal scroll and 44px review buttons on <=768px', async ({ page }) => {
    await page.goto(`/movies/${watched.slug}`);
    await dismissSplashBanner(page);
    await expect(page.locator('.review-card')).toBeVisible({ timeout: 15_000 });
    await atEachViewport(page, async (vp) => {
      await expectNoHorizontalScroll(page, `movie detail at ${vp.width}`);
      if (vp.width <= 768) {
        const hero = await page.locator('.hero-actions button').first().boundingBox();
        expect(hero!.height, `Book now at ${vp.width}`).toBeGreaterThanOrEqual(43.5);
      }
    });
  });
});

test.describe('CinemaUser: movie detail touch targets', () => {
  test.use({ storageState: SESSION.user, viewport: { width: 360, height: 740 } });

  // Regression: the "Save review" (.composer-btn) button was under 44px high at <=768px; the touch-target rule wants >= 44px.
  test('the save-review button is a 44px touch target on a phone', async ({ page }) => {
    await page.goto(`/movies/${watched.slug}`);
    await dismissSplashBanner(page);
    const save = await page.locator('.review-card .composer-btn').boundingBox();
    expect(save!.height).toBeGreaterThanOrEqual(43.5);
  });
});

// Last, after the touch-target describe too: that one still needs the watched ticket made in the first describe's beforeAll.
test.afterAll(async ({ request }) => {
  expect(await cleanupAll(request), 'cleanup of the showtime and invoice made for the watched movie').toEqual([]);
});
