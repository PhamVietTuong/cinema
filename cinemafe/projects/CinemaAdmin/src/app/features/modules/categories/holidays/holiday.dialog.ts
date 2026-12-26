import { Component, inject } from '@angular/core';
import { ADMIN_UI } from '../../../../shared/admin-ui';
import { FormBuilder, FormGroup, Validators } from '@angular/forms';
import { Store } from '@ngrx/store';
import { MatDialogRef, MAT_DIALOG_DATA } from '@angular/material/dialog';
import {
  CinemaServiceAgent,
  showLoading,
  hideLoading,
  showSuccess,
  showException,
} from 'CinemaLib';

type Dto = CinemaServiceAgent.HolidayDTO;

export interface HolidayDialogData {
  holiday: Dto | null;
}

/**
 * Create/edit form for a holiday, opened via MatDialog. Resolves `true` on save, `false` on cancel.
 * Standalone so it can also be opened from the overview module's holiday sidebar (a different,
 * separately lazy-loaded module than the one this file lives in).
 */
@Component({
  selector: 'app-holiday-dialog',
  standalone: true,
  imports: [...ADMIN_UI],
  templateUrl: './holiday.dialog.html',
})
export class HolidayDialog {
  private _svc = inject(CinemaServiceAgent.HttpService);
  private _fb = inject(FormBuilder);
  private _store = inject(Store);
  private _dialogRef = inject<MatDialogRef<HolidayDialog, boolean>>(MatDialogRef);

  readonly editingId: string | null;
  form: FormGroup;

  constructor() {
    const data = inject<HolidayDialogData>(MAT_DIALOG_DATA);

    this.editingId = data.holiday?.id ?? null;
    this.form = this._fb.group({
      name: [data.holiday?.name ?? '', Validators.required],
      date: [
        data.holiday?.date ? new Date(data.holiday.date).toISOString().split('T')[0] : '',
        Validators.required,
      ],
      priceMultiplier: [
        data.holiday?.priceMultiplier ?? 1.5,
        [Validators.required, Validators.min(0)],
      ],
    });
  }

  save(): void {
    if (!this.form.valid) {
      this.form.markAllAsTouched();
      return;
    }
    const v = this.form.value;
    const obs = this.editingId
      ? this._svc.updateHoliday(
          CinemaServiceAgent.UpdateHolidayRequest.fromJS({ ...v, id: this.editingId }),
        )
      : this._svc.createHoliday(CinemaServiceAgent.CreateHolidayRequest.fromJS(v));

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
