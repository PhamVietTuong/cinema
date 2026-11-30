import { test, expect } from './fixtures';
import { ADMIN, API_URL, uniqueName } from './helpers';
import { auth, call } from './data';

// API: filtering the promotion campaign list by name (`POST /api/Cinema/GetPromotionCampaigns`).
//
// The admin screen (and every other admin reference list) sends the search box as the entity field name, i.e.
// `filters: { name: "..." }`. PromotionCampaignManager used to read only `keyword`, so typing a campaign name did
// nothing and the full list came back (found by the e2e admin-ref-promotion-campaigns spec).
//
// Rules proved here: a `name` filter narrows the list to campaigns whose name contains the text; the older `keyword`
// key keeps working for existing API callers; an empty filter returns everything.
//
// Data: two campaigns named with a unique e2e marker, created through the real admin API and deleted in `finally`.

test.use({ baseURL: API_URL });

test.describe('API: promotion campaign name filter', () => {
  test('filters.name and filters.keyword both narrow the list by campaign name', { tag: ['@API-CIN-CAMPAIGN'] }, async ({ request }) => {
    const admin = await auth(request, ADMIN);
    const marker = uniqueName('e2e-campaign');
    const wanted = `${marker}-wanted`;
    const other = `${marker}-other`;
    const ids: string[] = [];

    const list = async (filters: Record<string, string>) => {
      const res = await call(request, 'POST', '/api/Cinema/GetPromotionCampaigns', {
        headers: admin,
        data: { pageIndex: 1, pageSize: 200, filters },
      });
      expect(res.status(), await res.text()).toBe(200);
      return (await res.json()).results as { id: string; name: string }[];
    };

    try {
      // ── Step 1 · Two campaigns, one of which the search text must single out ──
      for (const name of [wanted, other]) {
        const created = await call(request, 'POST', '/api/Cinema/CreatePromotionCampaign', { headers: admin, data: { name } });
        expect(created.status(), await created.text()).toBe(200);
        ids.push((await created.json()).id);
      }

      // ── Step 2 · The admin screen's filter key: `name` ──
      const byName = await list({ name: `${marker}-wanted` });
      expect(byName.map((c) => c.name), 'only the campaign whose name contains the text is returned').toEqual([wanted]);

      // ── Step 3 · The older `keyword` key still works for existing callers ──
      const byKeyword = await list({ keyword: `${marker}-wanted` });
      expect(byKeyword.map((c) => c.name)).toEqual([wanted]);

      // ── Step 4 · A shared fragment finds both; no filter lists at least both ──
      const both = await list({ name: marker });
      expect(both.map((c) => c.name).sort()).toEqual([other, wanted].sort());
      const all = await list({});
      expect(all.length).toBeGreaterThanOrEqual(2);
    } finally {
      for (const id of ids) {
        await call(request, 'DELETE', '/api/Cinema/DeletePromotionCampaign', { headers: admin, params: { id } });
      }
    }
  });
});
