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

type Dto = CinemaServiceAgent.SeatTypeDTO;

export interface SeatTypeDialogData {
  theaterId: string;
  seatType: Dto;
}

/** Edit form for a theater's fixed Standard/Double seat type, opened via MatDialog. Only
 * Name/Description/Color are editable — Kind is fixed and there is no create/delete. Resolves
 * `true` on save, `false` on cancel. */
@Component({
  selector: 'app-seat-type-dialog',
  templateUrl: './seat-type.dialog.html',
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
export class SeatTypeDialog {
  private _svc = inject(CinemaServiceAgent.HttpService);
  private _fb = inject(FormBuilder);
  private _store = inject<Store<any>>(Store);
  private _dialogRef = inject<MatDialogRef<SeatTypeDialog, boolean>>(MatDialogRef);
  private _data = inject<SeatTypeDialogData>(MAT_DIALOG_DATA);

  readonly editingId: string;
  form: FormGroup;

  constructor() {
    const _data = this._data;

    this.editingId = _data.seatType.id!;
    this.form = this._fb.group({
      name: [_data.seatType.name ?? '', Validators.required],
      color: [_data.seatType.color ?? '#808080', Validators.required],
      description: [_data.seatType.description ?? ''],
    });
  }

  save(): void {
    if (!this.form.valid) {
      this.form.markAllAsTouched();
      return;
    }
    const v = this.form.value;
    const obs = this._svc.updateSeatType(
      CinemaServiceAgent.UpdateSeatTypeRequest.fromJS({
        ...v,
        id: this.editingId,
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
