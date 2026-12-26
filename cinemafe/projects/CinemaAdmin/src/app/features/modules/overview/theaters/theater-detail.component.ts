import {
  ChangeDetectorRef,
  Component,
  OnInit,
  ChangeDetectionStrategy,
  inject,
} from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { FormBuilder, FormGroup, Validators, ReactiveFormsModule } from '@angular/forms';
import { TranslateService, TranslatePipe } from '@ngx-translate/core';
import { CinemaServiceAgent, VN_PHONE_PATTERN } from 'CinemaLib';
import { ImageUploadService } from '../../../../shared/image-upload.service';
import { MatIcon } from '@angular/material/icon';
import { MatTabGroup, MatTab, MatTabLabel } from '@angular/material/tabs';
import { TheaterRoomsComponent } from './theater-rooms.component';
import { TheaterRoomTypesComponent } from './theater-room-types.component';
import { TheaterSeatTypesComponent } from './theater-seat-types.component';
import { TheaterFoodComponent } from './theater-food.component';
import { TheaterCombosComponent } from './theater-combos.component';
import { TheaterTimeSlotsComponent } from './theater-time-slots.component';
import { TheaterTicketPricesComponent } from './theater-ticket-prices.component';
import { TheaterPatronCategoriesComponent } from './theater-patron-categories.component';
import { TheaterLoyaltyComponent } from './theater-loyalty.component';
import { TheaterStaffComponent } from './theater-staff.component';

/** Theater detail page: info on top, per-theater management tabs below. */
@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-theater-detail',
  templateUrl: './theater-detail.component.html',
  styleUrl: './theater-detail.component.scss',
  imports: [
    MatIcon,
    ReactiveFormsModule,
    MatTabGroup,
    MatTab,
    MatTabLabel,
    TheaterRoomsComponent,
    TheaterRoomTypesComponent,
    TheaterSeatTypesComponent,
    TheaterFoodComponent,
    TheaterCombosComponent,
    TheaterTimeSlotsComponent,
    TheaterTicketPricesComponent,
    TheaterPatronCategoriesComponent,
    TheaterLoyaltyComponent,
    TheaterStaffComponent,
    TranslatePipe,
  ],
})
export class TheaterDetailComponent implements OnInit {
  private _route = inject(ActivatedRoute);
  private _router = inject(Router);
  private _cinemaService = inject(CinemaServiceAgent.HttpService);
  private _fb = inject(FormBuilder);
  private _cdr = inject(ChangeDetectorRef);
  private _upload = inject(ImageUploadService);
  private _translate = inject(TranslateService);

  theaterId = '';
  saving = false;
  uploading = false;
  uploadError = '';
  form: FormGroup;

  constructor() {
    this.form = this._fb.group({
      name: ['', Validators.required],
      city: ['', Validators.required],
      address: ['', Validators.required],
      phone: ['', Validators.pattern(VN_PHONE_PATTERN)],
      email: ['', Validators.email],
      imageUrl: [''],
      latitude: [null, [Validators.min(-90), Validators.max(90)]],
      longitude: [null, [Validators.min(-180), Validators.max(180)]],
      maxSeatsPerBooking: [
        10,
        [Validators.required, Validators.min(1), Validators.max(50), Validators.pattern(/^\d+$/)],
      ],
    });
  }

  ngOnInit(): void {
    this.theaterId = this._route.snapshot.paramMap.get('id') ?? '';
    this.loadTheater();
  }

  loadTheater(): void {
    this._cinemaService.getTheater(this.theaterId).subscribe((t) => {
      this.form.patchValue({
        name: t.name,
        city: t.city,
        address: t.address,
        phone: t.phone,
        imageUrl: t.imageUrl,
        latitude: t.latitude,
        longitude: t.longitude,
        maxSeatsPerBooking: t.maxSeatsPerBooking,
      });
      this._cdr.markForCheck();
    });
  }

  onPickImage(e: Event): void {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) {
      return;
    }
    this.uploading = true;
    this.uploadError = '';
    this._upload.upload(file).subscribe({
      next: (url) => {
        this.form.patchValue({ imageUrl: url });
        this.uploading = false;
        this._cdr.markForCheck();
      },
      error: () => {
        this.uploadError = this._translate.instant('theaters.detail.uploadFailed');
        this.uploading = false;
        this._cdr.markForCheck();
      },
    });
  }

  save(): void {
    if (!this.form.valid) {
      this.form.markAllAsTouched();
      return;
    }
    this.saving = true;
    this._cinemaService
      .updateTheater(
        CinemaServiceAgent.UpdateTheaterRequest.fromJS({ ...this.form.value, id: this.theaterId }),
      )
      .subscribe({
        next: () => {
          this.saving = false;
          this._cdr.markForCheck();
        },
        error: () => {
          this.saving = false;
          this._cdr.markForCheck();
        },
      });
  }

  goBack(): void {
    this._router.navigate(['/theaters']);
  }
}
