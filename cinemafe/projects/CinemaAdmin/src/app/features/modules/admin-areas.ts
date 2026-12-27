import type { CanMatchFn } from '@angular/router';

/**
 * The first URL segments each lazy admin module owns. app.routes.ts guards every
 * `path: ''` + `loadChildren` entry with these, so the router only downloads the
 * module that owns the URL instead of trying each sibling in turn.
 *
 * Keep this file free of runtime imports: app.routes.ts is in the initial bundle.
 * A new route in a module must be listed here (admin-areas.spec.ts enforces it).
 */
export const OVERVIEW_SEGMENTS: readonly string[] = ['dashboard', 'reports', 'movies', 'users'];

export const THEATERS_SEGMENTS: readonly string[] = ['theaters'];

export const SHOW_TIMES_SEGMENTS: readonly string[] = ['showtimes'];

export const CATALOG_SEGMENTS: readonly string[] = [
  'age-restrictions',
  'movie-types',
  'memberships',
  'user-types',
  'holidays',
  'news',
  'templates',
  'promotion-campaigns',
];

export const OPERATIONS_SEGMENTS: readonly string[] = [
  'invoices',
  'comments',
  'audit-log',
  'promotion-programs',
  'splash-banners',
];

/** Matches a route only when the first URL segment is one the module owns. */
export function ownsSegment(owned: readonly string[]): CanMatchFn {
  return (_route, segments) => segments.length > 0 && owned.includes(segments[0].path);
}
