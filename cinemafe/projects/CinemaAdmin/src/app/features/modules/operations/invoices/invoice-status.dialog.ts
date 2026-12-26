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
  InvoiceStatusValues,
  showLoading,
  hideLoading,
  showSuccess,
  showException,
} from 'CinemaLib';
import { CdkScrollable } from '@angular/cdk/scrolling';
import { MatFormField, MatError } from '@angular/material/form-field';
import { MatSelect, MatOption } from '@angular/material/select';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { TranslatePipe } from '@ngx-translate/core';

type Dto = CinemaServiceAgent.InvoiceAdminDTO;

export interface InvoiceStatusDialogData {
  invoice: Dto;
}

/** Status-change form for an invoice, opened via MatDialog. Resolves `true` on save, `false` on cancel. */
@Component({
  selector: 'app-invoice-status-dialog',
  templateUrl: './invoice-status.dialog.html',
  imports: [
    MatDialogTitle,
    ReactiveFormsModule,
    CdkScrollable,
    MatDialogContent,
    MatFormField,
    MatSelect,
    MatOption,
    MatError,
    MatDialogActions,
    MatButton,
    MatIconButton,
    MatIcon,
    TranslatePipe,
  ],
})
export class InvoiceStatusDialog {
  private _svc = inject(CinemaServiceAgent.HttpService);
  private _fb = inject(FormBuilder);
  private _store = inject<Store<any>>(Store);
  private _dialogRef = inject<MatDialogRef<InvoiceStatusDialog, boolean>>(MatDialogRef);

  readonly editingId: string;
  readonly statuses = InvoiceStatusValues;
  form: FormGroup;

  constructor() {
    const data = inject<InvoiceStatusDialogData>(MAT_DIALOG_DATA);

    this.editingId = data.invoice.id ?? '';
    this.form = this._fb.group({
      status: [data.invoice.status, Validators.required],
    });
  }

  save(): void {
    if (!this.form.valid) {
      this.form.markAllAsTouched();
      return;
    }
    this._store.dispatch(showLoading());
    this._svc
      .updateInvoiceStatus(
        CinemaServiceAgent.UpdateInvoiceStatusRequest.fromJS({
          id: this.editingId,
          status: this.form.value.status,
        }),
      )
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
