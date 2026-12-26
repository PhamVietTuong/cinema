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

type Dto = CinemaServiceAgent.AgeRestrictionDTO;

export interface AgeRestrictionDialogData {
  ageRestriction: Dto | null;
}

/** Create/edit form for an age restriction, opened via MatDialog. Resolves `true` on save, `false` on cancel. */
@Component({
  selector: 'app-age-restriction-dialog',
  templateUrl: './age-restriction.dialog.html',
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
export class AgeRestrictionDialog {
  private _svc = inject(CinemaServiceAgent.HttpService);
  private _fb = inject(FormBuilder);
  private _store = inject<Store<any>>(Store);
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
