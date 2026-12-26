import { ChangeDetectorRef, Component, inject } from '@angular/core';
import { FormBuilder, FormGroup, Validators, ReactiveFormsModule } from '@angular/forms';
import { Store } from '@ngrx/store';
import {
  MatDialogRef,
  MAT_DIALOG_DATA,
  MatDialogTitle,
  MatDialogContent,
  MatDialogActions,
} from '@angular/material/dialog';
import {
  CinemaServiceAgent,
  showLoading,
  hideLoading,
  showSuccess,
  showException,
  VN_PHONE_PATTERN,
} from 'CinemaLib';
import { ImageUploadService } from '../../../../shared/image-upload.service';
import { CdkScrollable } from '@angular/cdk/scrolling';
import { MatFormField, MatError, MatHint } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { MatIcon } from '@angular/material/icon';
import { MatButton, MatIconButton } from '@angular/material/button';
import { TranslatePipe } from '@ngx-translate/core';

type Dto = CinemaServiceAgent.TheaterDTO;

export interface TheaterDialogData {
  theater: Dto | null;
}

/** Create/edit form for a theater, opened via MatDialog. Resolves `true` on save, `false` on cancel. */
@Component({
  selector: 'app-theater-dialog',
  templateUrl: './theater.dialog.html',
  imports: [
    MatDialogTitle,
    ReactiveFormsModule,
    CdkScrollable,
    MatDialogContent,
    MatFormField,
    MatInput,
    MatError,
    MatHint,
    MatIcon,
    MatDialogActions,
    MatButton,
    MatIconButton,
    TranslatePipe,
  ],
})
export class TheaterDialog {
  private _svc = inject(CinemaServiceAgent.HttpService);
  private _fb = inject(FormBuilder);
  private _store = inject<Store<any>>(Store);
  private _upload = inject(ImageUploadService);
  private _cdr = inject(ChangeDetectorRef);
  private _dialogRef = inject<MatDialogRef<TheaterDialog, boolean>>(MatDialogRef);

  readonly editingId: string | null;
  form: FormGroup;

  uploading = false;
  uploadError = '';

  constructor() {
    const data = inject<TheaterDialogData>(MAT_DIALOG_DATA);

    this.editingId = data.theater?.id ?? null;
    this.form = this._fb.group({
      name: [data.theater?.name ?? '', Validators.required],
      city: [data.theater?.city ?? '', Validators.required],
      address: [data.theater?.address ?? '', Validators.required],
      phone: [data.theater?.phone ?? '', Validators.pattern(VN_PHONE_PATTERN)],
      email: ['', Validators.email],
      latitude: [data.theater?.latitude ?? null, [Validators.min(-90), Validators.max(90)]],
      longitude: [data.theater?.longitude ?? null, [Validators.min(-180), Validators.max(180)]],
      maxSeatsPerBooking: [
        data.theater?.maxSeatsPerBooking ?? 10,
        [Validators.required, Validators.min(1), Validators.max(50), Validators.pattern(/^\d+$/)],
      ],
      imageUrl: [data.theater?.imageUrl ?? ''],
    });
  }

  onPickImage(event: Event): void {
    const file = (event.target as HTMLInputElement).files?.[0];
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
        this.uploadError = 'Tải ảnh thất bại.';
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
    const v = this.form.value;
    const obs = this.editingId
      ? this._svc.updateTheater(
          CinemaServiceAgent.UpdateTheaterRequest.fromJS({ ...v, id: this.editingId }),
        )
      : this._svc.createTheater(CinemaServiceAgent.CreateTheaterRequest.fromJS(v));

    this._store.dispatch(showLoading());
    obs
      .subscribe({
        next: () => {
          this._store.dispatch(showSuccess({}));
          this._dialogRef.close(true);
        },
        error: (error) => this._store.dispatch(showException({ error })),
      })
      .add(() => this._store.dispatch(hideLoading()));
  }

  cancel(): void {
    this._dialogRef.close(false);
  }
}
