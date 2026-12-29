import { Component, Input, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { MatDialog } from '@angular/material/dialog';
import { CinemaServiceAgent, BaseTableComponent, TablePage, TableSearchCriteria, DialogService, productKindLabel, showLoading, hideLoading, showSuccess, showException } from 'CinemaLib';
import { FoodAndDrinkDialog } from './food-and-drink.dialog';

type Dto = CinemaServiceAgent.FoodAndDrinkDTO;

/**
 * One theater's sellable catalog, filtered to the kinds a tab owns. The same component backs the
 * Food & drink tab (Food + Drink) and the Merchandise tab (souvenirs); combos have their own tab
 * because they carry a recipe. Only `kinds`, `createKind` and `i18n` differ between them.
 */
@Component({
  standalone: false,
  selector: 'app-theater-catalog',
  templateUrl: './theater-catalog.component.html',
  styleUrls: ['./theater-catalog-tab.scss'],
})
export class TheaterCatalogComponent extends BaseTableComponent<Dto> {
  private _svc = inject(CinemaServiceAgent.HttpService);
  private _dialog = inject(MatDialog);
  private _dialogService = inject(DialogService);

  @Input({ required: true }) theaterId!: string;

  /** Which kinds this tab lists. */
  @Input() kinds: CinemaServiceAgent.ProductKind[] = [
    CinemaServiceAgent.ProductKind.Food,
    CinemaServiceAgent.ProductKind.Drink,
  ];

  /** The kind the create dialog starts on. */
  @Input() createKind: CinemaServiceAgent.ProductKind = CinemaServiceAgent.ProductKind.Food;

  /**
   * Translation-key prefix for the three strings that differ per tab: `.subtitle`, `.add` and `.empty`.
   * Not named `i18n`: Angular reserves that attribute for its own localization and strips it from the
   * template, so the input would silently never be set.
   */
  @Input() i18nPrefix = 'theaters.food';

  kindLabel(row: Dto): string {
    return productKindLabel(row.kind);
  }

  /** A combo is listed by the Combo tab, but the stock column still has to recognise one. */
  isCombo(row: Dto): boolean {
    return row.kind === CinemaServiceAgent.ProductKind.Combo;
  }

  protected override _createSearchForm(): void {
    this.searchForm = this._formBuilder.group({});
  }

  protected _search(criteria: TableSearchCriteria): Observable<TablePage<Dto>> {
    // Load the theater's items (API max page size 200), keep the kinds this tab owns and page client-side.
    return this._svc
      .getFoodAndDrinks(
        CinemaServiceAgent.PagingSearchDTO.fromJS({
          pageIndex: 1,
          pageSize: 200,
          filters: criteria.filters,
        }),
      )
      .pipe(
        map((res) => {
          const foods = (res.results ?? []).filter((f) =>
            this.kinds.includes(f.kind ?? CinemaServiceAgent.ProductKind.Food),
          );
          const start = (criteria.pageIndex - 1) * criteria.pageSize;
          return {
            results: foods.slice(start, start + criteria.pageSize),
            totalCount: foods.length,
          };
        }),
      );
  }

  protected override _extraFilters(): Record<string, unknown> {
    return { theaterId: this.theaterId };
  }

  protected override _searchStateKey(): string {
    return this._router.url + '#' + this.i18nPrefix;
  }

  openCreate(): void {
    this._dialog
      .open(FoodAndDrinkDialog, {
        width: '600px',
        maxWidth: '100vw',
        data: { theaterId: this.theaterId, foodAndDrink: null, presetKind: this.createKind },
      })
      .afterClosed()
      .subscribe((saved) => {
        if (saved) {
          this.triggerSearch();
        }
      });
  }

  edit(item: Dto): void {
    this._dialog
      .open(FoodAndDrinkDialog, {
        width: '600px',
        maxWidth: '100vw',
        data: { theaterId: this.theaterId, foodAndDrink: item },
      })
      .afterClosed()
      .subscribe((saved) => {
        if (saved) {
          this.triggerSearch();
        }
      });
  }

  delete(id?: string): void {
    if (!id) {
      return;
    }
    this._dialogService
      .openConfirmDialog({ message: 'common.confirmDelete' })
      .afterClosed()
      .subscribe((confirmed) => {
        if (confirmed) {
          this._deleteConfirmed(id);
        }
      });
  }

  private _deleteConfirmed(id: string): void {
    this._store.dispatch(showLoading());
    this._svc
      .deleteFoodAndDrink(id)
      .subscribe({
        next: () => {
          this._store.dispatch(showSuccess({}));
          this.triggerSearch();
        },
        error: (error) => this._store.dispatch(showException({ error })),
      })
      .add(() => this._store.dispatch(hideLoading()));
  }
}
