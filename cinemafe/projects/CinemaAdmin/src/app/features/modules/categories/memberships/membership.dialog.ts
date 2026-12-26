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

type Dto = CinemaServiceAgent.MemberShipDTO;

export interface MembershipDialogData {
  membership: Dto | null;
}

/** Create/edit form for a membership tier, opened via MatDialog. Resolves `true` on save, `false` on cancel. */
@Component({
  selector: 'app-membership-dialog',
  templateUrl: './membership.dialog.html',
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
export class MembershipDialog {
  private _svc = inject(CinemaServiceAgent.HttpService);
  private _fb = inject(FormBuilder);
  private _store = inject<Store<any>>(Store);
  private _dialogRef = inject<MatDialogRef<MembershipDialog, boolean>>(MatDialogRef);

  readonly editingId: string | null;
  form: FormGroup;

  constructor() {
    const data = inject<MembershipDialogData>(MAT_DIALOG_DATA);

    this.editingId = data.membership?.id ?? null;
    this.form = this._fb.group({
      name: [data.membership?.name ?? '', Validators.required],
      minPoints: [data.membership?.minPoints ?? 0, [Validators.required, Validators.min(0)]],
      maxPoints: [data.membership?.maxPoints ?? 0, [Validators.required, Validators.min(0)]],
    });
  }

  save(): void {
    if (!this.form.valid) {
      this.form.markAllAsTouched();
      return;
    }
    const v = this.form.value;
    const obs = this.editingId
      ? this._svc.updateMemberShip(
          CinemaServiceAgent.UpdateMemberShipRequest.fromJS({ ...v, id: this.editingId }),
        )
      : this._svc.createMemberShip(CinemaServiceAgent.CreateMemberShipRequest.fromJS(v));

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
