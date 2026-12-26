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
  TemplateChannelValues,
  showLoading,
  hideLoading,
  showSuccess,
  showException,
} from 'CinemaLib';
import { CdkScrollable } from '@angular/cdk/scrolling';
import { MatFormField, MatError } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { MatSelect, MatOption } from '@angular/material/select';
import { MatCheckbox } from '@angular/material/checkbox';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { TranslatePipe } from '@ngx-translate/core';

type Dto = CinemaServiceAgent.TemplateDTO;

export interface TemplateDialogData {
  template: Dto | null;
}

/** Create/edit form for a notification template, opened via MatDialog. Resolves `true` on save, `false` on cancel. */
@Component({
  selector: 'app-template-dialog',
  templateUrl: './template.dialog.html',
  imports: [
    MatDialogTitle,
    ReactiveFormsModule,
    CdkScrollable,
    MatDialogContent,
    MatFormField,
    MatInput,
    MatError,
    MatSelect,
    MatOption,
    MatCheckbox,
    MatDialogActions,
    MatButton,
    MatIconButton,
    MatIcon,
    TranslatePipe,
  ],
})
export class TemplateDialog {
  private _svc = inject(CinemaServiceAgent.HttpService);
  private _fb = inject(FormBuilder);
  private _store = inject<Store<any>>(Store);
  private _dialogRef = inject<MatDialogRef<TemplateDialog, boolean>>(MatDialogRef);

  readonly editingId: string | null;
  readonly channelValues = TemplateChannelValues;
  readonly channelEmail = CinemaServiceAgent.TemplateChannel.Email;
  form: FormGroup;

  constructor() {
    const data = inject<TemplateDialogData>(MAT_DIALOG_DATA);

    const t = data.template;
    this.editingId = t?.id ?? null;
    this.form = this._fb.group({
      code: [{ value: t?.code ?? '', disabled: !!this.editingId }, Validators.required],
      name: [t?.name ?? '', Validators.required],
      channel: [t?.channel ?? this.channelEmail, Validators.required],
      subject: [t?.subject ?? ''],
      body: [t?.body ?? '', Validators.required],
      isActive: [t?.isActive ?? true],
    });

    this.form.get('channel')!.valueChanges.subscribe(() => this._updateSubjectValidator());
    this._updateSubjectValidator();
  }

  private _updateSubjectValidator(): void {
    const subject = this.form.get('subject')!;
    if (this.form.get('channel')!.value === this.channelEmail) {
      subject.setValidators([Validators.required]);
    } else {
      subject.clearValidators();
    }
    subject.updateValueAndValidity({ emitEvent: false });
  }

  save(): void {
    if (!this.form.valid) {
      this.form.markAllAsTouched();
      return;
    }
    const v = this.form.getRawValue();
    const obs = this.editingId
      ? this._svc.updateTemplate(
          CinemaServiceAgent.UpdateTemplateRequest.fromJS({ ...v, id: this.editingId }),
        )
      : this._svc.createTemplate(CinemaServiceAgent.CreateTemplateRequest.fromJS(v));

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
