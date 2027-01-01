import { TestBed } from '@angular/core/testing';
import { firstValueFrom, of } from 'rxjs';
import { CinemaServiceAgent } from './cinema-http.service';
import { LookupCacheService } from './lookup-cache.service';

describe('LookupCacheService', () => {
  const rows = Array.from({ length: 450 }, (_, i) => ({ id: `t${i}` }));
  const getTheaters = vi.fn((p: CinemaServiceAgent.PagingSearchDTO) => {
    const start = ((p.pageIndex ?? 1) - 1) * (p.pageSize ?? 0);
    return of({ results: rows.slice(start, start + (p.pageSize ?? 0)), totalCount: rows.length });
  });

  it('loads every page, so a dropdown search can find rows past the first page, and caches the list', async () => {
    TestBed.configureTestingModule({ providers: [{ provide: CinemaServiceAgent.HttpService, useValue: { getTheaters } }] });
    const lookup = TestBed.inject(LookupCacheService);
    expect((await firstValueFrom(lookup.theaters())).results!.map(t => t.id)).toEqual(rows.map(r => r.id));
    await firstValueFrom(lookup.theaters());
    expect(getTheaters).toHaveBeenCalledTimes(3);
  });
});
