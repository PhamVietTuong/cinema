import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';

import { DashboardComponent } from './dashboard/dashboard.component';
import { ReportsComponent } from './reports/reports.component';
import { MoviesManagementComponent } from './movies/movies-management.component';
import { MovieCastComponent, movieCastCanDeactivate } from './movies/movie-cast.component';
import { TheatersManagementComponent } from './theaters/theaters-management.component';
import { TheaterDetailComponent } from './theaters/theater-detail.component';
import { ShowTimesManagementComponent } from './show-times/show-times.component';
import { UsersManagementComponent } from './users/users-management.component';

/**
 * Overview admin pages — dashboard, reports, movies, theaters, showtimes and
 * users. Each page's component folder lives alongside this module (not under
 * the old per-feature folders under features/).
 *
 * The module owns routing and nothing else. Its pages are standalone, so each
 * compiles against its own `imports` — an NgModule's imports do not reach them,
 * and listing them here would change nothing. What they share is named once in
 * `shared/admin-ui.ts` and spread into each page's `imports`.
 *
 * Routing note: `app.routes.ts` has ONE pass-through entry (`path: ''`) that
 * loads this module; the routes below list each page's real, distinct path —
 * this module owns all of them, so Angular resolves straight to the matching
 * one instead of backtracking to a sibling.
 */
const routes: Routes = [
  { path: 'dashboard', component: DashboardComponent },
  { path: 'reports', component: ReportsComponent },
  { path: 'movies', component: MoviesManagementComponent },
  {
    path: 'movies/:id/cast',
    component: MovieCastComponent,
    canDeactivate: [movieCastCanDeactivate],
  },
  { path: 'theaters', component: TheatersManagementComponent },
  { path: 'theaters/:id', component: TheaterDetailComponent },
  { path: 'showtimes', component: ShowTimesManagementComponent },
  { path: 'users', component: UsersManagementComponent },
];

@NgModule({
  imports: [RouterModule.forChild(routes)],
})
export class OverviewModule {}
