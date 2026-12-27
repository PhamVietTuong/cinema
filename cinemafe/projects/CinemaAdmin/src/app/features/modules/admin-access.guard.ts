import { inject } from '@angular/core';
import { CanActivateFn, CanMatchFn, Router } from '@angular/router';
import { adminGuard, authGuard } from 'CinemaLib';

/**
 * The parent route's `authGuard` + `adminGuard`, repeated at match time. Angular
 * downloads `loadChildren` while matching, before any `canActivate` runs, so without
 * these a visitor who is about to be turned away still fetches the feature chunk.
 */
export const signedInCanMatch: CanMatchFn = (route) => {
  const url = inject(Router).currentNavigation()?.extractedUrl.toString() ?? '/';
  return run(authGuard, route, url);
};

export const adminCanMatch: CanMatchFn = (route) => run(adminGuard, route, '/');

function run(guard: CanActivateFn, route: unknown, url: string) {
  return guard(route as Parameters<CanActivateFn>[0], { url } as Parameters<CanActivateFn>[1]);
}
