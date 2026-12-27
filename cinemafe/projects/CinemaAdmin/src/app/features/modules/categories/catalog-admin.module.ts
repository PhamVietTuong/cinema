import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { SharedModule } from 'CinemaLib';
import { NgxDatatableModule } from '@swimlane/ngx-datatable';

import { AgeRestrictionsManagementComponent } from './age-restrictions/age-restrictions.component';
import { AgeRestrictionDialog } from './age-restrictions/age-restriction.dialog';
import { MovieTypesManagementComponent } from './movie-types/movie-types.component';
import { MovieTypeDialog } from './movie-types/movie-type.dialog';
import { MembershipsManagementComponent } from './memberships/memberships.component';
import { MembershipDialog } from './memberships/membership.dialog';
import { UserTypesManagementComponent } from './user-types/user-types.component';
import { UserTypeDialog } from './user-types/user-type.dialog';
import { HolidaysManagementComponent } from './holidays/holidays.component';
import { NewsManagementComponent } from './news/news.component';
import { NewsDialog } from './news/news.dialog';
import { TemplatesManagementComponent } from './templates/templates.component';
import { TemplateDialog } from './templates/template.dialog';
import { TemplatePreviewDialog } from './templates/template-preview.dialog';
import { PromotionCampaignsManagementComponent } from './promotion-campaigns/promotion-campaigns.component';
import { PromotionCampaignDialog } from './promotion-campaigns/promotion-campaign.dialog';

/** A new route here must also be listed in CATALOG_SEGMENTS (../admin-areas.ts). */
export const CATALOG_ROUTES: Routes = [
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
  declarations: [
    AgeRestrictionsManagementComponent,
    AgeRestrictionDialog,
    MovieTypesManagementComponent,
    MovieTypeDialog,
    MembershipsManagementComponent,
    MembershipDialog,
    UserTypesManagementComponent,
    UserTypeDialog,
    HolidaysManagementComponent,
    NewsManagementComponent,
    NewsDialog,
    TemplatesManagementComponent,
    TemplateDialog,
    TemplatePreviewDialog,
    PromotionCampaignsManagementComponent,
    PromotionCampaignDialog,
  ],
  imports: [
    SharedModule,
    NgxDatatableModule,
    MatCheckboxModule,
    RouterModule.forChild(CATALOG_ROUTES),
  ],
})
export class CatalogAdminModule {}
