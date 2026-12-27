import { Routes } from '@angular/router';
import { authGuard, adminGuard, homeRedirectGuard } from 'CinemaLib';
import { adminCanMatch, signedInCanMatch } from './features/modules/admin-access.guard';
import {
  CATALOG_SEGMENTS,
  OPERATIONS_SEGMENTS,
  OVERVIEW_SEGMENTS,
  SHOW_TIMES_SEGMENTS,
  THEATERS_SEGMENTS,
  ownsSegment,
} from './features/modules/admin-areas';

export const routes: Routes = [
  // Convenience aliases so /login and /auth/login both work
  { path: 'login', redirectTo: 'auth/login', pathMatch: 'full' },
  {
    path: 'auth',
    children: [
      {
        path: 'login',
        loadComponent: () =>
          import('./features/auth/login/login.component').then((m) => m.LoginComponent),
      },
    ],
  },
  // Where adminGuard sends non-admins. Must stay outside the authGuard tree below,
  // whose root redirects to /dashboard — routing there instead would loop forever.
  {
    path: 'forbidden',
    loadComponent: () =>
      import('./features/forbidden/forbidden.component').then((m) => m.ForbiddenComponent),
  },
  {
    path: '',
    // CinemaAdmin is Admin-only: staff roles are sent to /forbidden, which links to the Staff app.
    canActivate: [authGuard, adminGuard],
    children: [
      // Landing: Admin -> /dashboard, everyone else -> /forbidden.
      { path: '', pathMatch: 'full', canActivate: [homeRedirectGuard], children: [] },
      {
        path: 'profile',
        loadComponent: () =>
          import('./features/profile/profile.component').then((m) => m.ProfileComponent),
      },

      // ── Feature modules ────────────────────────────────────────────────────────
      // Each entry is a `path: ''` pass-through: the module's OWN routes array lists
      // the real paths. When `ownsSegment` returns false the entry is skipped and its
      // chunk is never fetched; without it Angular would download sibling modules one
      // after another until one owned the URL.
      // The segment lists are in features/modules/admin-areas.ts.
      {
        path: '',
        canMatch: [ownsSegment(OVERVIEW_SEGMENTS), signedInCanMatch, adminCanMatch],
        loadChildren: () =>
          import('./features/modules/overview/overview.module').then((m) => m.OverviewModule),
      },
      {
        path: '',
        canMatch: [ownsSegment(THEATERS_SEGMENTS), signedInCanMatch, adminCanMatch],
        loadChildren: () =>
          import('./features/modules/overview/theaters/theaters.module').then(
            (m) => m.TheatersModule,
          ),
      },
      {
        path: '',
        canMatch: [ownsSegment(SHOW_TIMES_SEGMENTS), signedInCanMatch, adminCanMatch],
        loadChildren: () =>
          import('./features/modules/overview/show-times/show-times.module').then(
            (m) => m.ShowTimesModule,
          ),
      },
      {
        path: '',
        canMatch: [ownsSegment(CATALOG_SEGMENTS), signedInCanMatch, adminCanMatch],
        loadChildren: () =>
          import('./features/modules/categories/catalog-admin.module').then(
            (m) => m.CatalogAdminModule,
          ),
      },
      {
        path: '',
        canMatch: [ownsSegment(OPERATIONS_SEGMENTS), signedInCanMatch, adminCanMatch],
        loadChildren: () =>
          import('./features/modules/operations/operations.module').then((m) => m.OperationsModule),
      },
    ],
  },
  // Fallback: send unknown URLs straight to login
  { path: '**', redirectTo: 'auth/login' },
];
