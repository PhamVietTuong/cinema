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

type Dto = CinemaServiceAgent.AgeRestrictionDTO;

export interface AgeRestrictionDialogData {
  ageRestriction: Dto | null;
}

/** Create/edit form for an age restriction, opened via MatDialog. Resolves `true` on save, `false` on cancel. */
@Component({
  selector: 'app-age-restriction-dialog',
  templateUrl: './age-restriction.dialog.html',
  imports: [...ADMIN_UI],
})
export class AgeRestrictionDialog {
  private _svc = inject(CinemaServiceAgent.HttpService);
  private _fb = inject(FormBuilder);
  private _store = inject(Store);
  private _dialogRef = inject<MatDialogRef<AgeRestrictionDialog, boolean>>(MatDialogRef);

  readonly editingId: string | null;
  form: FormGroup;

  constructor() {
    const data = inject<AgeRestrictionDialogData>(MAT_DIALOG_DATA);

    this.editingId = data.ageRestriction?.id ?? null;
    this.form = this._fb.group({
      code: [data.ageRestriction?.code ?? '', Validators.required],
      description: [data.ageRestriction?.description ?? '', Validators.required],
      minAge: [data.ageRestriction?.minAge ?? 0, [Validators.required, Validators.min(0)]],
    });
  }

  save(): void {
    if (!this.form.valid) {
      this.form.markAllAsTouched();
      return;
    }
    const v = this.form.value;
    const obs = this.editingId
      ? this._svc.updateAgeRestriction(
          CinemaServiceAgent.UpdateAgeRestrictionRequest.fromJS({ ...v, id: this.editingId }),
        )
      : this._svc.createAgeRestriction(CinemaServiceAgent.CreateAgeRestrictionRequest.fromJS(v));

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
