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
} from 'CinemaLib';
import { CdkScrollable } from '@angular/cdk/scrolling';
import { MatFormField, MatError, MatSuffix } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { MatSlideToggle } from '@angular/material/slide-toggle';
import { MatSelect, MatOption } from '@angular/material/select';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { TranslatePipe } from '@ngx-translate/core';

type Dto = CinemaServiceAgent.PatronCategoryDTO;

export interface PatronCategoryDialogData {
  theaterId: string;
  seatTypes: CinemaServiceAgent.SeatTypeDTO[];
  /** The row being edited, or null when creating. */
  category: Dto | null;
}

/** Create/edit form for a single, independent PatronCategory pricing row (e.g. "Adult" / Standard).
 * Rows are never grouped or merged by Name — editing or deleting one row never affects any other
 * row, even one sharing the same Name. Resolves `true` on save, `false` on cancel. */
@Component({
  selector: 'app-patron-category-dialog',
  templateUrl: './patron-category.dialog.html',
  styleUrls: ['./theater-catalog-tab.scss'],
  imports: [
    MatDialogTitle,
    ReactiveFormsModule,
    CdkScrollable,
    MatDialogContent,
    MatFormField,
    MatInput,
    MatError,
    MatSlideToggle,
    MatSelect,
    MatOption,
    MatSuffix,
    MatDialogActions,
    MatButton,
    MatIconButton,
    MatIcon,
    TranslatePipe,
  ],
})
export class PatronCategoryDialog {
  private _svc = inject(CinemaServiceAgent.HttpService);
  private _fb = inject(FormBuilder);
  private _store = inject<Store<any>>(Store);
  private _cdr = inject(ChangeDetectorRef);
  private _dialogRef = inject<MatDialogRef<PatronCategoryDialog, boolean>>(MatDialogRef);
  private _data = inject<PatronCategoryDialogData>(MAT_DIALOG_DATA);

  readonly isEditing: boolean;
  readonly seatTypes: CinemaServiceAgent.SeatTypeDTO[];
  form: FormGroup;
  /** Mirrors the requiresIdCheck control for the template, since zoneless CD isn't notified by a
   * plain `form.value` read when the control changes outside a template-bound event. */
  requiresIdCheck = false;

  constructor() {
    this.isEditing = !!this._data.category;
    this.seatTypes = this._data.seatTypes;
    const category = this._data.category;

    this.form = this._fb.group({
      name: [category?.name ?? '', Validators.required],
      description: [category?.description ?? ''],
      isActive: [category?.isActive ?? true],
      seatTypeId: [category?.seatTypeId ?? this.seatTypes[0]?.id, Validators.required],
      price: [category?.price ?? null, [Validators.required, Validators.min(0)]],
      requiresIdCheck: [category?.requiresIdCheck ?? false],
      idCheckMessage: [category?.idCheckMessage ?? ''],
    });

    this.requiresIdCheck = this.form.value.requiresIdCheck;
    this.form.get('requiresIdCheck')!.valueChanges.subscribe((value) => {
      this.requiresIdCheck = value;
      this._cdr.markForCheck();
    });
  }

  save(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    const v = this.form.value;
    const category = this._data.category;

    const obs = category
      ? this._svc.updatePatronCategory(
          CinemaServiceAgent.UpdatePatronCategoryRequest.fromJS({
            id: category.id,
            name: v.name,
            description: v.description,
            isActive: v.isActive,
            seatTypeId: v.seatTypeId,
            price: v.price,
            requiresIdCheck: v.requiresIdCheck,
            idCheckMessage: v.idCheckMessage,
          }),
        )
      : this._svc.createPatronCategory(
          CinemaServiceAgent.CreatePatronCategoryRequest.fromJS({
            theaterId: this._data.theaterId,
            name: v.name,
            description: v.description,
            isActive: v.isActive,
            seatTypeId: v.seatTypeId,
            price: v.price,
            requiresIdCheck: v.requiresIdCheck,
            idCheckMessage: v.idCheckMessage,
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
