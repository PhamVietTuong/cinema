import { ChangeDetectorRef, Component, inject } from '@angular/core';
import { FormArray, FormBuilder, FormGroup, Validators, ReactiveFormsModule } from '@angular/forms';
import { Store } from '@ngrx/store';
import { Observable, of } from 'rxjs';
import { map, switchMap, tap } from 'rxjs/operators';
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
import { ImageUploadService } from '../../../../shared/image-upload.service';
import { CdkScrollable } from '@angular/cdk/scrolling';
import { MatFormField, MatError } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { MatSlideToggle } from '@angular/material/slide-toggle';
import { MatSelect, MatOption } from '@angular/material/select';
import { TranslatePipe } from '@ngx-translate/core';

type Dto = CinemaServiceAgent.FoodAndDrinkDTO;

export interface FoodAndDrinkDialogData {
  theaterId: string;
  foodAndDrink: Dto | null;
  /** Create-mode only: start with the combo toggle ON and locked (opened from the Combo tab). */
  presetCombo?: boolean;
}

/** Create/edit form for a theater's food & drink item, opened via MatDialog. Resolves `true` on save, `false` on cancel. */
@Component({
  selector: 'app-food-and-drink-dialog',
  templateUrl: './food-and-drink.dialog.html',
  imports: [
    MatDialogTitle,
    ReactiveFormsModule,
    CdkScrollable,
    MatDialogContent,
    MatFormField,
    MatInput,
    MatError,
    MatButton,
    MatIcon,
    MatSlideToggle,
    MatSelect,
    MatOption,
    MatIconButton,
    MatDialogActions,
    TranslatePipe,
  ],
})
export class FoodAndDrinkDialog {
  private _svc = inject(CinemaServiceAgent.HttpService);
  private _fb = inject(FormBuilder);
  private _store = inject<Store<any>>(Store);
  private _cdr = inject(ChangeDetectorRef);
  private _upload = inject(ImageUploadService);
  private _dialogRef = inject<MatDialogRef<FoodAndDrinkDialog, boolean>>(MatDialogRef);
  private _data = inject<FoodAndDrinkDialogData>(MAT_DIALOG_DATA);

  editingId: string | null;
  /** Fixed when the dialog opens, so the title does not flip to 'edit' after a first save creates the item. */
  readonly isEditMode: boolean;
  /** Combo options live in the Combo tab: the food tab's dialog hides them (unless it edits an existing combo). */
  readonly showComboControls: boolean;
  form: FormGroup;

  /** This theater's non-combo foods, selectable as combo components. */
  componentOptions: Dto[] = [];
  /** Tracked items cannot become combos. */
  readonly isTracked: boolean;
  comboRowsError = false;

  /** The current load of the exact stock failed (edit mode): saving then leaves the stock untouched. */
  stockLoadFailed = false;
  /**
   * What the server holds for the stock fields. Null = unknown (still loading, load failed, or a combo, which
   * holds no stock), in which case save() never sends a stock change.
   */
  private _stockBaseline: { track: boolean; qty: number } | null = null;

  uploading = false;
  uploadError = '';

  constructor() {
    const _data = this._data;

    this.editingId = _data.foodAndDrink?.id ?? null;
    this.isEditMode = !!_data.foodAndDrink?.id;
    this.showComboControls = !!_data.presetCombo || !!_data.foodAndDrink?.isCombo;
    this.form = this._fb.group({
      name: [_data.foodAndDrink?.name ?? '', Validators.required],
      price: [_data.foodAndDrink?.price ?? 0, [Validators.required, Validators.min(0)]],
      imageUrl: [_data.foodAndDrink?.imageUrl ?? ''],
      description: [_data.foodAndDrink?.description ?? ''],
      isAvailable: [_data.foodAndDrink?.isAvailable ?? true],
      isDrink: [_data.foodAndDrink?.isDrink ?? false],
      isCombo: [
        {
          value: _data.presetCombo ? true : (_data.foodAndDrink?.isCombo ?? false),
          disabled: !!_data.presetCombo || !!_data.foodAndDrink?.trackInventory,
        },
      ],
      components: this._fb.array([]),
      trackStock: [false],
      stockQuantity: [
        { value: 0, disabled: true },
        [
          Validators.required,
          Validators.min(0),
          Validators.max(1000000),
          Validators.pattern(/^\d+$/),
        ],
      ],
    });
    this.isTracked = !!_data.foodAndDrink?.trackInventory;
    if (_data.presetCombo) {
      this.addRow();
    }
    this._loadComponentOptions();
    if (_data.foodAndDrink?.isCombo && this.editingId) {
      this._loadRecipe(this.editingId);
    }
    if (!this.showComboControls) {
      this._initStock();
    }
  }

  /** Create mode starts untracked; edit mode loads the exact stock (the public list only shows a capped number). */
  private _initStock(): void {
    if (!this.editingId) {
      this._stockBaseline = { track: false, qty: 0 };
      return;
    }
    this.form.controls['trackStock'].disable();
    this._svc.getFoodStock(this.editingId).subscribe({
      next: (stock) => {
        this._applyStock(!!stock.trackInventory, stock.quantityOnHand ?? 0);
        this.form.controls['trackStock'].enable();
        this._syncQuantityControl();
        this._cdr.markForCheck();
      },
      error: (error) => {
        this.stockLoadFailed = true;
        this._store.dispatch(showException({ error }));
        this._cdr.markForCheck();
      },
    });
  }

  private _applyStock(track: boolean, qty: number): void {
    this._stockBaseline = { track, qty };
    this.form.patchValue({ trackStock: track, stockQuantity: qty });
  }

  private _syncQuantityControl(): void {
    const quantity = this.form.controls['stockQuantity'];
    if (this.form.controls['trackStock'].value) {
      quantity.enable();
    } else {
      quantity.disable();
    }
  }

  onTrackToggle(): void {
    this._syncQuantityControl();
  }

  get rows(): FormArray {
    return this.form.get('components') as FormArray;
  }

  get isCombo(): boolean {
    return !!this.form.get('isCombo')?.value;
  }

  addRow(componentId = '', quantity = 1): void {
    this.rows.push(
      this._fb.group({
        componentId: [componentId, Validators.required],
        quantity: [quantity, [Validators.required, Validators.min(1), Validators.max(100)]],
      }),
    );
    this.comboRowsError = false;
  }

  removeRow(index: number): void {
    this.rows.removeAt(index);
  }

  onComboToggle(): void {
    if (this.isCombo && this.rows.length === 0) {
      this.addRow();
    }
    this.comboRowsError = false;
  }

  /** Options for one row: excludes components already chosen in other rows. */
  optionsFor(index: number): Dto[] {
    const chosen = new Set<string>();
    this.rows.controls.forEach((c, i) => {
      if (i !== index && c.value.componentId) {
        chosen.add(c.value.componentId);
      }
    });
    return this.componentOptions.filter((o) => !chosen.has(o.id!));
  }

  private _loadComponentOptions(): void {
    this._svc
      .getFoodAndDrinks(
        CinemaServiceAgent.PagingSearchDTO.fromJS({
          pageIndex: 1,
          pageSize: 200,
          filters: { theaterId: this._data.theaterId },
        }),
      )
      .subscribe({
        next: (res) => {
          this.componentOptions = (res.results ?? []).filter(
            (f) => !f.isCombo && f.id !== this.editingId,
          );
          this._cdr.markForCheck();
        },
        error: (error) => this._store.dispatch(showException({ error })),
      });
  }

  private _loadRecipe(comboId: string): void {
    this._svc.getComboComponents(comboId).subscribe({
      next: (items) => {
        (items ?? []).forEach((i) => this.addRow(i.componentId, i.quantity));
        this._cdr.markForCheck();
      },
      error: (error) => this._store.dispatch(showException({ error })),
    });
  }

  onPickImage(event: Event, controlName: string): void {
    const file = (event.target as HTMLInputElement).files?.[0];
    if (!file) {
      return;
    }
    this.uploading = true;
    this.uploadError = '';
    this._upload.upload(file).subscribe({
      next: (url) => {
        this.form.patchValue({ [controlName]: url });
        this.uploading = false;
        this._cdr.markForCheck();
      },
      error: () => {
        this.uploadError = 'Tải ảnh thất bại.';
        this.uploading = false;
        this._cdr.markForCheck();
      },
    });
  }

  save(): void {
    if (!this.form.valid) {
      this.form.markAllAsTouched();
      return;
    }
    if (this.isCombo && this.rows.length === 0) {
      this.comboRowsError = true;
      return;
    }
    const { name, price, imageUrl, description, isAvailable, isDrink } = this.form.value;
    const v = {
      name,
      price,
      imageUrl,
      description,
      isAvailable,
      isDrink: !this.isCombo && !!isDrink,
    };
    const wasCombo = !!this._data.foodAndDrink?.isCombo;
    const isCombo = this.isCombo;

    this._store.dispatch(showLoading());
    const saved$: Observable<string> = this.editingId
      ? this._svc
          .updateFoodAndDrink(
            CinemaServiceAgent.UpdateFoodAndDrinkRequest.fromJS({
              ...v,
              id: this.editingId,
              theaterId: this._data.theaterId,
            }),
          )
          .pipe(map(() => this.editingId as string))
      : this._svc
          .createFoodAndDrink(
            CinemaServiceAgent.CreateFoodAndDrinkRequest.fromJS({
              ...v,
              theaterId: this._data.theaterId,
            }),
          )
          .pipe(
            map((created) => {
              // Remember the new id so a retry after a failed composition save updates instead of duplicating.
              this.editingId = created.id ?? null;
              return created.id as string;
            }),
          );

    saved$
      .pipe(
        switchMap((id) => {
          if (!isCombo && !wasCombo) {
            return of(id);
          }
          const components = isCombo
            ? this.rows.controls.map((c) =>
                CinemaServiceAgent.ComboComponentItem.fromJS({
                  componentId: c.value.componentId,
                  quantity: Number(c.value.quantity),
                }),
              )
            : [];
          return this._svc
            .saveComboComposition(
              CinemaServiceAgent.SaveComboRequest.fromJS({ comboId: id, isCombo, components }),
            )
            .pipe(map(() => id));
        }),
        switchMap((id) => this._saveStock(id, isCombo)),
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

  /** Sends the stock fields only when they differ from what the server holds; a combo never carries stock. */
  private _saveStock(id: string, isCombo: boolean): Observable<unknown> {
    const baseline = this._stockBaseline;
    if (isCombo || !baseline) {
      return of(null);
    }
    const raw = this.form.getRawValue();
    const track = !!raw.trackStock;
    const qty = track ? Number(raw.stockQuantity) : 0;
    if (track === baseline.track && (!track || qty === baseline.qty)) {
      return of(null);
    }
    return this._svc
      .setFoodStock(
        CinemaServiceAgent.SetFoodStockRequest.fromJS({
          foodAndDrinkId: id,
          trackInventory: track,
          quantity: qty,
        }),
      )
      .pipe(
        // A retry after a later failure must not resend what the server already holds.
        tap((stock) => {
          this._stockBaseline = { track: !!stock.trackInventory, qty: stock.quantityOnHand ?? 0 };
        }),
      );
  }

  cancel(): void {
    this._dialogRef.close(false);
  }
}
