import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';

import { AgeRestrictionsManagementComponent } from './age-restrictions/age-restrictions.component';
import { MovieTypesManagementComponent } from './movie-types/movie-types.component';
import { MembershipsManagementComponent } from './memberships/memberships.component';
import { UserTypesManagementComponent } from './user-types/user-types.component';
import { HolidaysManagementComponent } from './holidays/holidays.component';
import { NewsManagementComponent } from './news/news.component';
import { TemplatesManagementComponent } from './templates/templates.component';
import { PromotionCampaignsManagementComponent } from './promotion-campaigns/promotion-campaigns.component';

const routes: Routes = [
  { path: 'age-restrictions', component: AgeRestrictionsManagementComponent },
  { path: 'movie-types', component: MovieTypesManagementComponent },
  { path: 'memberships', component: MembershipsManagementComponent },
  { path: 'user-types', component: UserTypesManagementComponent },
  { path: 'holidays', component: HolidaysManagementComponent },
  { path: 'news', component: NewsManagementComponent },
  { path: 'templates', component: TemplatesManagementComponent },
  { path: 'promotion-campaigns', component: PromotionCampaignsManagementComponent },
];

@NgModule({
  imports: [RouterModule.forChild(routes)],
})
export class CatalogAdminModule {}
