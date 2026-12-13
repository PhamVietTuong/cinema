import { test, expect } from './fixtures';
import { ADMIN, API_URL, CUSTOMER, uniqueName } from './helpers';
import { auth, call } from './data';

// API: reference-data CRUD round-trips and the paging contract.
//
// Rules proved: API-PAGING (every list is POST PagingSearchDTO -> DefaultSearchResults), API-CIN-AGE/-MTYPE/-MEMBER/
// -HOLIDAY/-NEWS/-CAMPAIGN/-TEMPLATE/-USERTYPE (create -> read -> update -> delete, 404 after delete, anonymous 401 and
// Customer 403 on every write), BR-OPS-06 (templates are admin-authored content, distinct from preferences) and the
// published-only news visibility (api-spec section 3).
//
// Data: every record is named `e2e-<kind>-<timestamp>-<rand>` and deleted in the same test (finally). If a delete fails
// the name still carries the `e2e-` prefix so it can be found. Nothing seeded is touched.

test.use({ baseURL: API_URL });

interface Kind {
  name: string;
  list: string;
  get: string;
  create: string;
  update: string;
  del: string;
  /** Reads need an Admin token (documented as Admin-only). */
  adminRead?: boolean;
  make: (unique: string) => Record<string, unknown>;
  change: (unique: string) => Record<string, unknown>;
  /** Field that carries the unique marker (used to assert update + search). */
  field: string;
  tag: string;
}

const KINDS: Kind[] = [
  {
    name: 'AgeRestriction', list: 'GetAgeRestrictions', get: 'GetAgeRestriction', create: 'CreateAgeRestriction', update: 'UpdateAgeRestriction', del: 'DeleteAgeRestriction',
    make: (u) => ({ code: u.slice(0, 20), description: `${u} description`, minAge: 7 }),
    change: (u) => ({ code: u.slice(0, 20), description: `${u} changed`, minAge: 9 }), field: 'description', tag: '@API-CIN-AGE',
  },
  {
    name: 'MovieType', list: 'GetMovieTypes', get: 'GetMovieType', create: 'CreateMovieType', update: 'UpdateMovieType', del: 'DeleteMovieType',
    make: (u) => ({ name: u }), change: (u) => ({ name: `${u}-changed` }), field: 'name', tag: '@API-CIN-MTYPE',
  },
  {
    name: 'MemberShip', list: 'GetMemberShips', get: 'GetMemberShip', create: 'CreateMemberShip', update: 'UpdateMemberShip', del: 'DeleteMemberShip',
    make: (u) => ({ name: u, minPoints: 900_000_000, maxPoints: 900_000_100 }), change: (u) => ({ name: `${u}-changed`, minPoints: 900_000_000, maxPoints: 900_000_200 }), field: 'name', tag: '@API-CIN-MEMBER',
  },
  {
    name: 'Holiday', list: 'GetHolidays', get: 'GetHoliday', create: 'CreateHoliday', update: 'UpdateHoliday', del: 'DeleteHoliday',
    make: (u) => ({ name: u, date: '2090-03-14', priceMultiplier: 1.5 }), change: (u) => ({ name: `${u}-changed`, date: '2090-03-14', priceMultiplier: 1.8 }), field: 'name', tag: '@API-CIN-HOLIDAY',
  },
  {
    name: 'News', list: 'GetNewsList', get: 'GetNews', create: 'CreateNews', update: 'UpdateNews', del: 'DeleteNews',
    make: (u) => ({ title: u, content: 'e2e body', isPublished: true }), change: (u) => ({ title: `${u}-changed`, content: 'e2e body changed', isPublished: true }), field: 'title', tag: '@API-CIN-NEWS',
  },
  {
    name: 'UserType', list: 'GetUserTypes', get: 'GetUserType', create: 'CreateUserType', update: 'UpdateUserType', del: 'DeleteUserType', adminRead: true,
    make: (u) => ({ name: u }), change: (u) => ({ name: `${u}-changed` }), field: 'name', tag: '@API-CIN-USERTYPE',
  },
  {
    name: 'PromotionCampaign', list: 'GetPromotionCampaigns', get: 'GetPromotionCampaign', create: 'CreatePromotionCampaign', update: 'UpdatePromotionCampaign', del: 'DeletePromotionCampaign',
    make: (u) => ({ name: u }), change: (u) => ({ name: `${u}-changed` }), field: 'name', tag: '@API-CIN-CAMPAIGN',
  },
  {
    name: 'Template', list: 'GetTemplates', get: 'GetTemplate', create: 'CreateTemplate', update: 'UpdateTemplate', del: 'DeleteTemplate', adminRead: true,
    make: (u) => ({ code: u, name: `${u} name`, channel: 0, subject: 'e2e', body: 'Hello {{name}}', isActive: true }),
    change: (u) => ({ name: `${u} changed`, channel: 0, subject: 'e2e changed', body: 'Hello again', isActive: false }), field: 'name', tag: '@BR-OPS-06',
  },
];

for (const k of KINDS) {
  test.describe(`API: ${k.name} reference data`, () => {
    test(`${k.name}: create -> read -> update -> delete round trip`, { tag: [k.tag, '@API-PAGING'] }, async ({ request }) => {
      const admin = await auth(request, ADMIN);
      const unique = uniqueName(`e2e-${k.name.toLowerCase()}`);
      let id = '';
      try {
        // ── Create ──
        const created = await call(request, 'POST', `/api/Cinema/${k.create}`, { headers: admin, data: k.make(unique) });
        expect(created.status(), await created.text()).toBe(200);
        const row = await created.json();
        id = row.id;
        expect(id, 'create returns the new id').toBeTruthy();

        // ── Read by id (anonymous unless the kind is documented Admin-only) ──
        const readHeaders = k.adminRead ? admin : undefined;
        const got = await call(request, 'GET', `/api/Cinema/${k.get}`, { headers: readHeaders, params: { id } });
        expect(got.status()).toBe(200);
        expect((await got.json()).id).toBe(id);

        // ── Appears in the paged list (DefaultSearchResults) ──
        const page = await call(request, 'POST', `/api/Cinema/${k.list}`, { headers: readHeaders, data: { pageIndex: 1, pageSize: 200 } });
        expect(page.status()).toBe(200);
        const list = await page.json();
        expect(Object.keys(list).sort()).toEqual(expect.arrayContaining(['countPerPage', 'page', 'results', 'totalCount']));
        const total = list.totalCount as number;
        if (total <= 200) {
          expect(list.results.some((r: any) => r.id === id), 'the new record is listed').toBe(true);
        }

        // ── Update ──
        const upd = await call(request, 'PUT', `/api/Cinema/${k.update}`, { headers: admin, data: { id, ...k.change(unique) } });
        expect(upd.status(), await upd.text()).toBe(200);
        const after = await (await call(request, 'GET', `/api/Cinema/${k.get}`, { headers: readHeaders, params: { id } })).json();
        expect(String(after[k.field]), 'the change is persisted').toContain('changed');

        // ── Unhappy: unknown id is 404, not a server error ──
        const ghost = await call(request, 'GET', `/api/Cinema/${k.get}`, { headers: readHeaders, params: { id: '31313131-3131-4131-8131-313131313131' } });
        expect(ghost.status()).toBe(404);
        const ghostUpdate = await call(request, 'PUT', `/api/Cinema/${k.update}`, { headers: admin, data: { id: '31313131-3131-4131-8131-313131313131', ...k.change(unique) } });
        expect(ghostUpdate.status()).toBe(404);
      } finally {
        if (id) {
          const del = await call(request, 'DELETE', `/api/Cinema/${k.del}`, { headers: admin, params: { id } });
          expect(del.status(), 'delete removes the record').toBe(204);
          const gone = await call(request, 'GET', `/api/Cinema/${k.get}`, { headers: k.adminRead ? admin : undefined, params: { id } });
          expect(gone.status(), 'a deleted record is 404').toBe(404);
        }
      }
    });

    test(`${k.name}: writes are Admin-only (anonymous 401, Customer 403)`, { tag: [k.tag, '@BR-AUTH-10'] }, async ({ request }) => {
      const customer = await auth(request, CUSTOMER);
      const body = k.make(uniqueName(`e2e-${k.name.toLowerCase()}`));
      const anon = await call(request, 'POST', `/api/Cinema/${k.create}`, { data: body });
      expect(anon.status()).toBe(401);
      const forbidden = await call(request, 'POST', `/api/Cinema/${k.create}`, { headers: customer, data: body });
      expect(forbidden.status(), 'a Customer is refused with 403, never 401').toBe(403);
      const del = await call(request, 'DELETE', `/api/Cinema/${k.del}`, { headers: customer, params: { id: '31313131-3131-4131-8131-313131313131' } });
      expect(del.status()).toBe(403);
      if (k.adminRead) {
        expect((await call(request, 'POST', `/api/Cinema/${k.list}`, { data: { pageIndex: 1, pageSize: 5 } })).status(), 'Admin-only read, anonymous').toBe(401);
        expect((await call(request, 'POST', `/api/Cinema/${k.list}`, { headers: customer, data: { pageIndex: 1, pageSize: 5 } })).status(), 'Admin-only read, Customer').toBe(403);
      }
    });

    test(`${k.name}: paging honours pageSize, pageIndex and the 0..200 range`, { tag: ['@API-PAGING'] }, async ({ request }) => {
      const headers = k.adminRead ? await auth(request, ADMIN) : undefined;
      const p1 = await (await call(request, 'POST', `/api/Cinema/${k.list}`, { headers, data: { pageIndex: 1, pageSize: 2 } })).json();
      expect(p1.results.length).toBeLessThanOrEqual(2);
      expect(p1.countPerPage).toBe(2);
      expect(p1.page).toBe(1);
      if (p1.totalCount > 2) {
        const p2 = await (await call(request, 'POST', `/api/Cinema/${k.list}`, { headers, data: { pageIndex: 2, pageSize: 2 } })).json();
        expect(p2.page).toBe(2);
        expect(p2.results.map((r: any) => r.id), 'page 2 holds different rows than page 1').not.toEqual(p1.results.map((r: any) => r.id));
      }
      // Why: PageSize has [Range(0,200)] so one call cannot pull the whole table; 0 means "default".
      const tooBig = await call(request, 'POST', `/api/Cinema/${k.list}`, { headers, data: { pageIndex: 1, pageSize: 201 } });
      expect(tooBig.status()).toBe(400);
      const negative = await call(request, 'POST', `/api/Cinema/${k.list}`, { headers, data: { pageIndex: -1, pageSize: 5 } });
      expect(negative.status()).toBe(400);
      const zero = await call(request, 'POST', `/api/Cinema/${k.list}`, { headers, data: { pageIndex: 1, pageSize: 0 } });
      expect(zero.status(), 'PageSize 0 falls back to the default page size').toBe(200);
    });
  });
}

test.describe('API: news visibility', () => {
  test('a draft article is hidden from the public but visible to Admin', { tag: ['@API-CIN-NEWS'] }, async ({ request }) => {
    const admin = await auth(request, ADMIN);
    const title = uniqueName('e2e-news-draft');
    const created = await (await call(request, 'POST', '/api/Cinema/CreateNews', { headers: admin, data: { title, content: 'draft', isPublished: false } })).json();
    try {
      // Why: a caller who is not Admin never receives drafts, whatever isPublished filter they send; GetNews of a draft is 404.
      expect((await call(request, 'GET', '/api/Cinema/GetNews', { params: { id: created.id } })).status(), 'anonymous GetNews of a draft').toBe(404);
      expect((await call(request, 'GET', '/api/Cinema/GetNews', { headers: await auth(request, CUSTOMER), params: { id: created.id } })).status(), 'Customer GetNews of a draft').toBe(404);
      const publicList = await (await call(request, 'POST', '/api/Cinema/GetNewsList', { data: { pageIndex: 1, pageSize: 200, filters: { isPublished: 'false' } } })).json();
      expect(publicList.results.some((r: any) => r.id === created.id), 'the isPublished=false filter does not leak drafts').toBe(false);
      expect((await call(request, 'GET', '/api/Cinema/GetNews', { headers: admin, params: { id: created.id } })).status(), 'Admin sees drafts').toBe(200);
    } finally {
      await call(request, 'DELETE', '/api/Cinema/DeleteNews', { headers: admin, params: { id: created.id } });
    }
  });
});

test.describe('API: template rules', () => {
  test('a template Code is unique and immutable', { tag: ['@BR-OPS-06', '@API-CIN-TEMPLATE'] }, async ({ request }) => {
    const admin = await auth(request, ADMIN);
    const code = uniqueName('e2e-code');
    const make = (c: string) => ({ code: c, name: 'e2e tpl', channel: 0, subject: 's', body: 'b', isActive: true });
    const first = await (await call(request, 'POST', '/api/Cinema/CreateTemplate', { headers: admin, data: make(code) })).json();
    try {
      const dup = await call(request, 'POST', '/api/Cinema/CreateTemplate', { headers: admin, data: make(code) });
      expect(dup.status(), 'duplicate Code is refused').toBe(400);
      // Update has no Code field: it is the lookup key used by the sending code and cannot change.
      await call(request, 'PUT', '/api/Cinema/UpdateTemplate', { headers: admin, data: { id: first.id, name: 'renamed', channel: 0, subject: 's', body: 'b', isActive: true, code: 'hacked' } });
      const after = await (await call(request, 'GET', '/api/Cinema/GetTemplate', { headers: admin, params: { id: first.id } })).json();
      expect(after.code).toBe(code);
      expect((await call(request, 'POST', '/api/Cinema/CreateTemplate', { headers: admin, data: { ...make(uniqueName('e2e-code')), body: '' } })).status(), 'Body is required').toBe(400);
    } finally {
      await call(request, 'DELETE', '/api/Cinema/DeleteTemplate', { headers: admin, params: { id: first.id } });
    }
  });
});
