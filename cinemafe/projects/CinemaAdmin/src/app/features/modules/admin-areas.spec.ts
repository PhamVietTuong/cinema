import { Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { CanMatchFn, Route, Router, Routes, UrlSegment } from '@angular/router';
import { Store } from '@ngrx/store';
import { of } from 'rxjs';
import { routes as appRoutes } from '../../app.routes';
import { adminCanMatch, signedInCanMatch } from './admin-access.guard';
import {
  CATALOG_SEGMENTS,
  OPERATIONS_SEGMENTS,
  OVERVIEW_SEGMENTS,
  SHOW_TIMES_SEGMENTS,
  THEATERS_SEGMENTS,
  ownsSegment,
} from './admin-areas';
import { CatalogAdminModule, CATALOG_ROUTES } from './categories/catalog-admin.module';
import { OperationsModule, OPERATIONS_ROUTES } from './operations/operations.module';
import { OverviewModule, OVERVIEW_ROUTES } from './overview/overview.module';
import { ShowTimesModule, SHOW_TIMES_ROUTES } from './overview/show-times/show-times.module';
import { TheatersModule, THEATERS_ROUTES } from './overview/theaters/theaters.module';

const AREAS: [string, readonly string[], Routes, Type<unknown>][] = [
  ['overview', OVERVIEW_SEGMENTS, OVERVIEW_ROUTES, OverviewModule],
  ['theaters', THEATERS_SEGMENTS, THEATERS_ROUTES, TheatersModule],
  ['show-times', SHOW_TIMES_SEGMENTS, SHOW_TIMES_ROUTES, ShowTimesModule],
  ['catalog', CATALOG_SEGMENTS, CATALOG_ROUTES, CatalogAdminModule],
  ['operations', OPERATIONS_SEGMENTS, OPERATIONS_ROUTES, OperationsModule],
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

describe('app.routes feature entries', () => {
  const entries = appRoutes
    .flatMap((route) => route.children ?? [])
    .filter((route) => route.loadChildren);
  const matches = (entry: Route, segment: string) => {
    const owns = entry.canMatch![0] as CanMatchFn;
    return owns(entry, segmentsOf(segment), {} as never) === true;
  };

  it.each(AREAS)('mounts %s once, for its own segments', async (_name, owned, _routes, module) => {
    for (const segment of owned) {
      const owners = entries.filter((entry) => matches(entry, segment));
      expect(owners.length, segment).toBe(1);
      expect(await owners[0].loadChildren!(), segment).toBe(module);
    }
  });

  it('checks sign-in and role on every entry', () => {
    expect(entries.length).toBe(AREAS.length);
    for (const entry of entries) {
      expect(entry.canMatch).toContain(signedInCanMatch);
      expect(entry.canMatch).toContain(adminCanMatch);
    }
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
