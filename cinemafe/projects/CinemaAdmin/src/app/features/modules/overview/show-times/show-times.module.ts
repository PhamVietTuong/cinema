import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { SharedModule } from 'CinemaLib';

import { ShowTimesManagementComponent } from './show-times.component';
import { ShowTimeDialog } from './show-time.dialog';

/** Show-time scheduling; loaded only for `/showtimes`.
 * A new route here must also be listed in SHOW_TIMES_SEGMENTS (../../admin-areas.ts). */
export const SHOW_TIMES_ROUTES: Routes = [
  { path: 'showtimes', component: ShowTimesManagementComponent },
];

@NgModule({
  declarations: [ShowTimesManagementComponent, ShowTimeDialog],
  imports: [SharedModule, RouterModule.forChild(SHOW_TIMES_ROUTES)],
})
export class ShowTimesModule {}
