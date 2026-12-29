import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { SharedModule } from 'CinemaLib';
import { RichTextEditorComponent } from '../../../shared/rich-text-editor.component';
import { NgxDatatableModule } from '@swimlane/ngx-datatable';

import { DashboardComponent } from './dashboard/dashboard.component';
import { ReportsComponent } from './reports/reports.component';
import { MoviesManagementComponent } from './movies/movies-management.component';
import { MovieDialog } from './movies/movie.dialog';
import { MovieCastComponent, movieCastCanDeactivate } from './movies/movie-cast.component';
import { UsersManagementComponent } from './users/users-management.component';
import { UserDialog } from './users/user.dialog';

/**
 * Overview admin pages — dashboard, reports, movies and users. One module instead of one
 * .module.ts per page, since each page shares the same imports. Each page's component folder
 * lives alongside this module (not under the old per-feature folders under features/).
 * Theaters and show-times have their own modules (./theaters, ./show-times).
 *
 * Routing note: `app.routes.ts` has one `path: ''` entry for this module, guarded
 * by `OVERVIEW_SEGMENTS` (../admin-areas.ts) so it loads only for a URL it owns.
 * A new route here must be listed there too.
 */
export const OVERVIEW_ROUTES: Routes = [
  { path: 'dashboard', component: DashboardComponent },
  { path: 'reports', component: ReportsComponent },
  { path: 'movies', component: MoviesManagementComponent },
  { path: 'movies/:id/cast', component: MovieCastComponent, canDeactivate: [movieCastCanDeactivate] },
  { path: 'users', component: UsersManagementComponent },
];

@NgModule({
  declarations: [
    DashboardComponent,
    ReportsComponent,
    MoviesManagementComponent,
    MovieDialog,
    MovieCastComponent,
    UsersManagementComponent,
  ],
  imports: [
    SharedModule,
    UserDialog,
    RichTextEditorComponent,
    NgxDatatableModule,
    RouterModule.forChild(OVERVIEW_ROUTES),
  ],
})
export class OverviewModule {}
