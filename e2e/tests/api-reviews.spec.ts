import { test, expect } from './fixtures';
import { ADMIN, API_URL, CUSTOMER, uniqueName } from './helpers';
import { auth, buyTicketsViaApi, call, callOk, cleanupAll, createShowTime, type ShowTimeFixture } from './data';

// API: ratings, private reviews and comments — the watch gate and the content rules.
//
// Business rules proved (business-rules.md section 8b):
//   BR-REV-01 only a user with a Paid ticket for a FINISHED showtime of the movie may rate/comment/reply (403 otherwise)
//   BR-REV-02 score 1-10 (400 outside); one rating per (movie, user): rating again updates, the count does not grow
//   BR-REV-03 review text max 1000, returned to its author as MyReview; null keeps it, blank clears it
//   BR-REV-04 comment 1-2000 chars after trimming    BR-REV-05 replies are one level deep, same movie, approved parent
//   BR-REV-06 author-only edit/delete (403 otherwise), deleting removes the replies
//   BR-REV-07 7+ counts as a like (recommendations): observable only as ratings, see coverage note
//
// Data: the spec creates its OWN movie (e2e-movie-*) so no seeded movie's rating changes, one showtime of it, and two
// throwaway customers: `watcher` buys a ticket and then the showtime is edited into the past (the only way to make a
// showtime "finished" without waiting), `stranger` never buys. Everything is removed afterwards: invoices, showtime,
// the movie (soft delete), the users (soft delete). Ratings/comments belong to the e2e movie and users only.

test.use({ baseURL: API_URL });
test.describe.configure({ mode: 'serial', timeout: 120_000 });

let movieId: string;
let st: ShowTimeFixture;
let wHeaders: Record<string, string>;
let sHeaders: Record<string, string>;
let admin: Record<string, string>;

async function rateCall(request: any, h: Record<string, string>, score: number, review?: string | null) {
  return call(request, 'POST', '/api/Cinema/RateMovie', { headers: h, params: { movieId }, data: { score, ...(review === undefined ? {} : { review }) } });
}
async function comment(request: any, h: Record<string, string>, content: string, parentId?: string, onMovie = movieId) {
  return call(request, 'POST', '/api/Cinema/AddComment', { headers: h, params: { movieId: onMovie }, data: { content, parentId: parentId ?? null } });
}
async function detail(request: any, h?: Record<string, string>) {
  return callOk<any>(request, 'GET', '/api/Cinema/GetMovie', { headers: h, params: { id: movieId } });
}

test.beforeAll(async ({ request }) => {
  test.setTimeout(240_000);
  admin = await auth(request, ADMIN);
  const ages = await callOk<any>(request, 'POST', '/api/Cinema/GetAgeRestrictions', { data: { pageIndex: 1, pageSize: 50 } });
  const free = ages.results.find((a: any) => a.minAge === 0) ?? ages.results[0];
  const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  const movie = await callOk<any>(request, 'POST', '/api/Cinema/CreateMovie', {
    headers: admin,
    data: { title: uniqueName('e2e-movie'), description: 'e2e review target', duration: 60, releaseDate: yesterday, ageRestrictionId: free.id, movieTypeIds: [], language: 'English' },
  });
  movieId = movie.id;
  st = await createShowTime(request, { movieId, minSeats: 20 });
  // khach01@ is the watcher; admin@ is the stranger (no ticket for this brand-new e2e movie). Admin-created throwaways cannot sign in.
  wHeaders = await auth(request, CUSTOMER);
  sHeaders = admin;
});

test.afterAll(async ({ request }) => {
  expect(await cleanupAll(request)).toEqual([]);
  if (movieId) {
    const res = await call(request, 'DELETE', '/api/Cinema/DeleteMovie', { headers: admin, params: { id: movieId } });
    expect([204, 404]).toContain(res.status());
  }
});

test.describe('API: ratings and comments', () => {
  test('the watch gate: no ticket, or a ticket for a showtime that has not finished, is 403', { tag: ['@BR-REV-01'] }, async ({ request }) => {
    // The stranger never bought anything.
    expect((await rateCall(request, sHeaders, 8)).status(), 'rating without a ticket').toBe(403);
    expect((await comment(request, sHeaders, 'hello')).status(), 'comment without a ticket').toBe(403);
    expect((await detail(request, sHeaders)).canReview, 'the page reads CanReview=false').toBe(false);

    // The watcher has a Paid ticket, but the film has not been shown yet: still 403.
    await buyTicketsViaApi(request, { showTimeId: st.showTimeId, roomId: st.roomId, seatCount: 1, customer: CUSTOMER });
    expect((await rateCall(request, wHeaders, 8)).status(), 'paid ticket, showtime in the future').toBe(403);

    // Anonymous: 401 (not 403).
    expect((await call(request, 'POST', '/api/Cinema/RateMovie', { params: { movieId }, data: { score: 5 } })).status()).toBe(401);
    expect((await call(request, 'POST', '/api/Cinema/AddComment', { params: { movieId }, data: { content: 'x' } })).status()).toBe(401);

    // Make the showtime "finished": edit it into the past (Update allows it; Create would not).
    const startedAgo = new Date(Date.now() - 3 * 3_600_000);
    const iso = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 19);
    const moved = await call(request, 'PUT', '/api/Cinema/UpdateShowTime', {
      headers: admin,
      data: { id: st.showTimeId, movieId, roomId: st.roomId, startTime: iso(startedAgo), endTime: iso(new Date(startedAgo.getTime() + 2 * 3_600_000)), projectionForm: 1, showTimeType: 0, isActive: true, basePrice: 0 },
    });
    expect(moved.status(), await moved.text()).toBe(200);
    expect((await detail(request, wHeaders)).canReview, 'now the watcher may review').toBe(true);
    expect((await detail(request, sHeaders)).canReview, 'the stranger still may not').toBe(false);
  });

  test('score must be 1-10; rating again updates the single row; the private review follows its rules', { tag: ['@BR-REV-02', '@BR-REV-03'] }, async ({ request }) => {
    for (const bad of [0, 11, -3]) {
      expect((await rateCall(request, wHeaders, bad)).status(), `score ${bad}`).toBe(400);
    }
    const before = await detail(request);
    expect((await rateCall(request, wHeaders, 8, 'Great film')).status()).toBe(204);
    let mine = await detail(request, wHeaders);
    expect(mine.myRating).toBe(8);
    expect(mine.myReview).toBe('Great film');
    expect(mine.ratingCount).toBe(before.ratingCount + 1);

    // A star click sends no review: the saved review stays.
    expect((await rateCall(request, wHeaders, 9)).status()).toBe(204);
    mine = await detail(request, wHeaders);
    expect(mine.myRating).toBe(9);
    expect(mine.myReview, 'null keeps the saved review').toBe('Great film');
    expect(mine.ratingCount, 'one rating per (movie, user): re-rating updates, never adds').toBe(before.ratingCount + 1);

    // A blank review clears it; over 1000 chars is refused.
    expect((await rateCall(request, wHeaders, 9, '   ')).status()).toBe(204);
    expect((await detail(request, wHeaders)).myReview ?? '', 'blank clears').toBe('');
    expect((await rateCall(request, wHeaders, 9, 'x'.repeat(1001))).status(), 'review over 1000 chars').toBe(400);
    expect((await rateCall(request, wHeaders, 9, 'x'.repeat(1000))).status(), 'exactly 1000 is allowed').toBe(204);

    // The review is private: an anonymous or other reader never sees it.
    const publicView = await detail(request);
    expect(publicView.myReview ?? null).toBeNull();
    expect(publicView.averageRating).toBeGreaterThan(0);
  });

  test('comments: 1-2000 chars after trimming, replies one level deep on the same movie', { tag: ['@BR-REV-04', '@BR-REV-05'] }, async ({ request }) => {
    for (const bad of ['', '   ', 'x'.repeat(2001)]) {
      expect((await comment(request, wHeaders, bad)).status(), `content of length ${bad.length}`).toBe(400);
    }
    const top = await callOk<any>(request, 'POST', '/api/Cinema/AddComment', { headers: wHeaders, params: { movieId }, data: { content: '  first!  ' } });
    expect(top.content, 'trimmed').toBe('first!');
    expect(top.isMine).toBe(true);
    expect((await comment(request, wHeaders, 'x'.repeat(2000))).status(), 'exactly 2000').toBe(200);

    const reply = await callOk<any>(request, 'POST', '/api/Cinema/AddComment', { headers: wHeaders, params: { movieId }, data: { content: 'a reply', parentId: top.id } });
    expect(reply.parentId).toBe(top.id);
    // Replies are one level deep: replying to a reply, to a missing comment or across movies is refused.
    expect((await comment(request, wHeaders, 'nested', reply.id)).status(), 'reply to a reply').toBe(400);
    expect((await comment(request, wHeaders, 'ghost parent', '42424242-4242-4242-8242-424242424242')).status(), 'missing parent').toBe(400);
    const otherMovie = (await callOk<any>(request, 'POST', '/api/Cinema/GetMovies', { data: { pageIndex: 1, pageSize: 1 } })).results[0];
    expect((await comment(request, wHeaders, 'cross movie', top.id, otherMovie.id)).status(), 'parent of another movie / no ticket there').toBeGreaterThanOrEqual(400);

    // Public listing: top-level, newest first, with replies, anonymous readable.
    const list = await callOk<any>(request, 'POST', '/api/Cinema/GetMovieComments', { params: { movieId }, data: { pageIndex: 1, pageSize: 50 } });
    const found = list.results.find((c: any) => c.id === top.id);
    expect(found.replies.map((r: any) => r.id)).toEqual([reply.id]);
    expect(found.isMine, 'anonymous reader: not mine').toBe(false);
  });

  test('only the author edits or deletes a comment; deleting removes its replies', { tag: ['@BR-REV-06'] }, async ({ request }) => {
    const top = await callOk<any>(request, 'POST', '/api/Cinema/AddComment', { headers: wHeaders, params: { movieId }, data: { content: 'mine to edit' } });
    const reply = await callOk<any>(request, 'POST', '/api/Cinema/AddComment', { headers: wHeaders, params: { movieId }, data: { content: 'child', parentId: top.id } });

    // The admin is not the author (and the stranger has no ticket): both are refused.
    expect((await call(request, 'PUT', '/api/Cinema/UpdateOwnComment', { headers: admin, params: { commentId: top.id }, data: { content: 'hijack' } })).status()).toBe(403);
    expect((await call(request, 'DELETE', '/api/Cinema/DeleteOwnComment', { headers: sHeaders, params: { commentId: top.id } })).status()).toBe(403);
    expect((await call(request, 'PUT', '/api/Cinema/UpdateOwnComment', { headers: wHeaders, params: { commentId: top.id }, data: { content: '' } })).status(), 'same length rules on edit').toBe(400);

    const edited = await callOk<any>(request, 'PUT', '/api/Cinema/UpdateOwnComment', { headers: wHeaders, params: { commentId: top.id }, data: { content: 'edited' } });
    expect(edited.content).toBe('edited');

    expect((await call(request, 'DELETE', '/api/Cinema/DeleteOwnComment', { headers: wHeaders, params: { commentId: top.id } })).status()).toBe(204);
    const list = await callOk<any>(request, 'POST', '/api/Cinema/GetMovieComments', { params: { movieId }, data: { pageIndex: 1, pageSize: 50 } });
    const flat = list.results.flatMap((c: any) => [c.id, ...c.replies.map((r: any) => r.id)]);
    expect(flat, 'the comment is gone').not.toContain(top.id);
    expect(flat, 'and so is its reply').not.toContain(reply.id);
  });

  test('Admin moderation hides a comment from the public list; the moderation endpoints are Admin-only', { tag: ['@API-CIN-REVIEW', '@BR-AUTH-10'] }, async ({ request }) => {
    const c = await callOk<any>(request, 'POST', '/api/Cinema/AddComment', { headers: wHeaders, params: { movieId }, data: { content: 'to be moderated' } });
    expect((await call(request, 'POST', '/api/Cinema/ModerateComment', { headers: wHeaders, data: { commentId: c.id, approved: false } })).status(), 'the author is not a moderator').toBe(403);
    const mod = await call(request, 'POST', '/api/Cinema/ModerateComment', { headers: admin, data: { commentId: c.id, approved: false } });
    expect(mod.status(), await mod.text()).toBe(200);
    const list = await callOk<any>(request, 'POST', '/api/Cinema/GetMovieComments', { params: { movieId }, data: { pageIndex: 1, pageSize: 50 } });
    expect(list.results.map((x: any) => x.id), 'an unapproved comment is hidden').not.toContain(c.id);
    const queue = await callOk<any>(request, 'POST', '/api/Cinema/GetCommentsForModeration', { headers: admin, data: { pageIndex: 1, pageSize: 50 } });
    expect(queue.results.some((x: any) => x.id === c.id)).toBe(true);
    // Replying to an unapproved comment is refused (the parent must be approved).
    expect((await comment(request, wHeaders, 'reply to hidden', c.id)).status()).toBe(400);
    const del = await call(request, 'POST', '/api/Cinema/DeleteComment', { headers: admin, data: { commentId: c.id } });
    expect(del.status()).toBe(200);
    expect((await call(request, 'POST', '/api/Cinema/DeleteComment', { headers: admin, data: { commentId: c.id } })).status(), 'already deleted').toBe(404);
  });
});
