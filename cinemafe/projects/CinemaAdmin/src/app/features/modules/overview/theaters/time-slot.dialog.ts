import { Component, inject } from '@angular/core';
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
} from 'CinemaLib';
import { CdkScrollable } from '@angular/cdk/scrolling';
import { MatFormField, MatError } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { TranslatePipe } from '@ngx-translate/core';

type Dto = CinemaServiceAgent.TimeSlotDTO;

export interface TimeSlotDialogData {
  theaterId: string;
  timeSlot: Dto | null;
}

/** Create/edit form for a theater time slot, opened via MatDialog. Resolves `true` on save, `false` on cancel. */
@Component({
  selector: 'app-time-slot-dialog',
  templateUrl: './time-slot.dialog.html',
  imports: [
    MatDialogTitle,
    ReactiveFormsModule,
    CdkScrollable,
    MatDialogContent,
    MatFormField,
    MatInput,
    MatError,
    MatDialogActions,
    MatButton,
    MatIconButton,
    MatIcon,
    TranslatePipe,
  ],
})
export class TimeSlotDialog {
  private _svc = inject(CinemaServiceAgent.HttpService);
  private _fb = inject(FormBuilder);
  private _store = inject<Store<any>>(Store);
  private _dialogRef = inject<MatDialogRef<TimeSlotDialog, boolean>>(MatDialogRef);
  private _data = inject<TimeSlotDialogData>(MAT_DIALOG_DATA);

  readonly editingId: string | null;
  form: FormGroup;

  constructor() {
    const _data = this._data;

    this.editingId = _data.timeSlot?.id ?? null;
    this.form = this._fb.group({
      name: [_data.timeSlot?.name ?? '', Validators.required],
      startTime: [_data.timeSlot?.startTime ?? '08:00', Validators.required],
      endTime: [_data.timeSlot?.endTime ?? '12:00', Validators.required],
    });
  }

  save(): void {
    if (!this.form.valid) {
      this.form.markAllAsTouched();
      return;
    }
    const v = this.form.value;
    const obs = this.editingId
      ? this._svc.updateTimeSlot(
          CinemaServiceAgent.UpdateTimeSlotRequest.fromJS({
            ...v,
            id: this.editingId,
            theaterId: this._data.theaterId,
          }),
        )
      : this._svc.createTimeSlot(
          CinemaServiceAgent.CreateTimeSlotRequest.fromJS({
            ...v,
            theaterId: this._data.theaterId,
          }),
        );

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
