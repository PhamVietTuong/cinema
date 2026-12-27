import { TestBed } from '@angular/core/testing';
import { Route, Router, Routes, UrlSegment } from '@angular/router';
import { Store } from '@ngrx/store';
import { of } from 'rxjs';
import { adminCanMatch, signedInCanMatch } from './admin-access.guard';
import {
  CATALOG_SEGMENTS,
  OPERATIONS_SEGMENTS,
  OVERVIEW_SEGMENTS,
  SHOW_TIMES_SEGMENTS,
  THEATERS_SEGMENTS,
  ownsSegment,
} from './admin-areas';
import { CATALOG_ROUTES } from './categories/catalog-admin.module';
import { OPERATIONS_ROUTES } from './operations/operations.module';
import { OVERVIEW_ROUTES } from './overview/overview.module';
import { SHOW_TIMES_ROUTES } from './overview/show-times/show-times.module';
import { THEATERS_ROUTES } from './overview/theaters/theaters.module';

const AREAS: [string, readonly string[], Routes][] = [
  ['overview', OVERVIEW_SEGMENTS, OVERVIEW_ROUTES],
  ['theaters', THEATERS_SEGMENTS, THEATERS_ROUTES],
  ['show-times', SHOW_TIMES_SEGMENTS, SHOW_TIMES_ROUTES],
  ['catalog', CATALOG_SEGMENTS, CATALOG_ROUTES],
  ['operations', OPERATIONS_SEGMENTS, OPERATIONS_ROUTES],
];

const segmentsOf = (url: string) =>
  url
    .split('/')
    .filter(Boolean)
    .map((path) => new UrlSegment(path, {}));

describe('admin areas', () => {
  it.each(AREAS)('%s lists exactly the first segments its routes use', (_name, owned, routes) => {
    const used = new Set(routes.map((route) => route.path!.split('/')[0]));
    expect([...owned].sort()).toEqual([...used].sort());
  });

  it('gives every segment one owner', () => {
    const all = AREAS.flatMap(([, owned]) => owned);
    expect(new Set(all).size).toBe(all.length);
  });

  it.each([
    ['theaters', true],
    ['theaters/123', true],
    ['invoices', false],
    ['', false],
  ])('ownsSegment matches "%s": %s', (url, expected) => {
    expect(ownsSegment(['theaters'])({} as Route, segmentsOf(url), {} as never)).toBe(expected);
  });
});

describe('admin match guards', () => {
  /** Runs both guards for a user of `userTypeName`, or an anonymous visitor when null. */
  async function match(userTypeName: string | null) {
    // The auth selectors are told apart by what they return: a boolean or the user.
    const state = {
      auth: { user: userTypeName ? { userTypeName } : null, token: userTypeName ? 't' : null },
    };
    TestBed.configureTestingModule({
      providers: [
        {
          provide: Store,
          useValue: { select: (selector: (s: unknown) => unknown) => of(selector(state)) },
        },
        {
          provide: Router,
          useValue: {
            currentNavigation: () => ({ extractedUrl: '/invoices?page=2' }),
            createUrlTree: (commands: string[], extras?: object) => ({ commands, ...extras }),
          },
        },
      ],
    });
    const results: unknown[] = [];
    for (const guard of [signedInCanMatch, adminCanMatch]) {
      const result = TestBed.runInInjectionContext(() => guard({} as Route, [], {} as never));
      (result as ReturnType<typeof of>).subscribe((value) => results.push(value));
    }
    return results;
  }

  it('lets an admin match', async () => {
    expect(await match('Admin')).toEqual([true, true]);
  });

  it('sends a non-admin to /forbidden', async () => {
    expect(await match('Staff')).toEqual([true, { commands: ['/forbidden'] }]);
  });

  it('sends an anonymous visitor to login first, keeping the url', async () => {
    const [signedIn] = await match(null);
    expect(signedIn).toEqual({
      commands: ['/auth/login'],
      queryParams: { returnUrl: '/invoices?page=2' },
    });
  });
});
