import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { SharedModule } from 'CinemaLib';
import { NgxDatatableModule } from '@swimlane/ngx-datatable';

import { TheatersManagementComponent } from './theaters-management.component';
import { TheaterDialog } from './theater.dialog';
import { TheaterDetailComponent } from './theater-detail.component';
import { TheaterRoomsComponent } from './theater-rooms.component';
import { RoomDialog } from './room.dialog';
import { SeatMapDialog } from './seat-map.dialog';
import { TheaterRoomTypesComponent } from './theater-room-types.component';
import { RoomTypeDialog } from './room-type.dialog';
import { RoomTypePricesDialog } from './room-type-prices.dialog';
import { TheaterSeatTypesComponent } from './theater-seat-types.component';
import { SeatTypeDialog } from './seat-type.dialog';
import { TheaterPatronCategoriesComponent } from './theater-patron-categories.component';
import { PatronCategoryDialog } from './patron-category.dialog';
import { TheaterLoyaltyComponent } from './theater-loyalty.component';
import { TheaterCatalogComponent } from './theater-catalog.component';
import { TheaterStaffComponent } from './theater-staff.component';
import { TheaterCombosComponent } from './theater-combos.component';
import { FoodAndDrinkDialog } from './food-and-drink.dialog';
import { TheaterTimeSlotsComponent } from './theater-time-slots.component';
import { TimeSlotDialog } from './time-slot.dialog';
import { TheaterTicketPricesComponent } from './theater-ticket-prices.component';
import { TicketPriceDialog } from './ticket-price.dialog';
import { HolidaySidebarComponent } from './holiday-sidebar.component';

/** Theater list and the per-theater detail tabs; loaded only for `/theaters` URLs.
 * A new route here must also be listed in THEATERS_SEGMENTS (../../admin-areas.ts). */
export const THEATERS_ROUTES: Routes = [
  { path: 'theaters', component: TheatersManagementComponent },
  { path: 'theaters/:id', component: TheaterDetailComponent },
];

@NgModule({
  declarations: [
    TheatersManagementComponent,
    TheaterDialog,
    TheaterDetailComponent,
    TheaterRoomsComponent,
    RoomDialog,
    SeatMapDialog,
    TheaterRoomTypesComponent,
    RoomTypeDialog,
    RoomTypePricesDialog,
    TheaterSeatTypesComponent,
    SeatTypeDialog,
    TheaterPatronCategoriesComponent,
    PatronCategoryDialog,
    TheaterLoyaltyComponent,
    TheaterCatalogComponent,
    TheaterStaffComponent,
    TheaterCombosComponent,
    FoodAndDrinkDialog,
    TheaterTimeSlotsComponent,
    TimeSlotDialog,
    TheaterTicketPricesComponent,
    TicketPriceDialog,
    HolidaySidebarComponent,
  ],
  imports: [SharedModule, NgxDatatableModule, RouterModule.forChild(THEATERS_ROUTES)],
})
export class TheatersModule {}
