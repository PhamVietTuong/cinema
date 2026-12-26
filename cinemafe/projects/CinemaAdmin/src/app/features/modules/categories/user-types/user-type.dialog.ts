import { Component, inject } from '@angular/core';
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

type Dto = CinemaServiceAgent.UserTypeDTO;

export interface UserTypeDialogData {
  userType: Dto | null;
}

/** Create/edit form for a user type, opened via MatDialog. Resolves `true` on save, `false` on cancel. */
@Component({
  selector: 'app-user-type-dialog',
  standalone: false,
  templateUrl: './user-type.dialog.html',
})
export class UserTypeDialog {
  private _svc = inject(CinemaServiceAgent.HttpService);
  private _fb = inject(FormBuilder);
  private _store = inject<Store<any>>(Store);
  private _dialogRef = inject<MatDialogRef<UserTypeDialog, boolean>>(MatDialogRef);

  readonly editingId: string | null;
  form: FormGroup;

  constructor() {
    const data = inject<UserTypeDialogData>(MAT_DIALOG_DATA);

    this.editingId = data.userType?.id ?? null;
    this.form = this._fb.group({
      name: [data.userType?.name ?? '', Validators.required],
    });
  }

  save(): void {
    if (!this.form.valid) {
      this.form.markAllAsTouched();
      return;
    }
    const v = this.form.value;
    const obs = this.editingId
      ? this._svc.updateUserType(
          CinemaServiceAgent.UpdateUserTypeRequest.fromJS({ ...v, id: this.editingId }),
        )
      : this._svc.createUserType(CinemaServiceAgent.CreateUserTypeRequest.fromJS(v));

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
