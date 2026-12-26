import { ChangeDetectorRef, Component, Input, OnInit, inject } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { Store } from '@ngrx/store';
import {
  CinemaServiceAgent,
  DialogService,
  showLoading,
  hideLoading,
  showSuccess,
  showException,
} from 'CinemaLib';
import { PatronCategoryDialog } from './patron-category.dialog';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { MatCard, MatCardContent } from '@angular/material/card';
import { MatTooltip } from '@angular/material/tooltip';
import { EmptyStateComponent } from '../../../../../../../CinemaLib/src/lib/components/empty-state/empty-state.component';
import { TranslatePipe } from '@ngx-translate/core';
import { VndPipe } from '../../../../../../../CinemaLib/src/lib/pipes/vnd.pipe';

type Dto = CinemaServiceAgent.PatronCategoryDTO;

/** Patron-category pricing management scoped to a single theater. Each PatronCategory row is an
 * independent (Name, seat kind) pricing entry — rows are never grouped, merged, or cascaded by
 * Name; editing/deleting one row never affects another. The dataset is small (a handful of rows),
 * so it's loaded in full rather than paged. */
@Component({
  selector: 'app-theater-patron-categories',
  templateUrl: './theater-patron-categories.component.html',
  styleUrls: ['./theater-catalog-tab.scss'],
  imports: [
    MatButton,
    MatIcon,
    MatCard,
    MatIconButton,
    MatTooltip,
    EmptyStateComponent,
    MatCardContent,
    TranslatePipe,
    VndPipe,
  ],
})
export class TheaterPatronCategoriesComponent implements OnInit {
  private _cd = inject(ChangeDetectorRef);
  private _svc = inject(CinemaServiceAgent.HttpService);
  private _dialog = inject(MatDialog);
  private _dialogService = inject(DialogService);
  private _store = inject<Store<any>>(Store);

  @Input({ required: true }) theaterId!: string;

  seatTypes: CinemaServiceAgent.SeatTypeDTO[] = [];
  rows: Dto[] = [];
  loading = false;

  ngOnInit(): void {
    this._svc
      .getSeatTypes(
        CinemaServiceAgent.PagingSearchDTO.fromJS({
          pageIndex: 1,
          pageSize: 100,
          filters: { theaterId: this.theaterId },
        }),
      )
      .subscribe((r) => {
        this.seatTypes = (r.results ?? []).sort((a, b) => (a.kind ?? 0) - (b.kind ?? 0));
        this._cd.markForCheck();
      });
    this._load();
  }

  private _load(): void {
    this.loading = true;
    this._cd.markForCheck();
    this._svc.getPatronCategoriesByTheater(this.theaterId).subscribe({
      next: (rows) => {
        this.rows = (rows ?? []).sort(
          (a, b) => (a.name ?? '').localeCompare(b.name ?? '') || (a.kind ?? 0) - (b.kind ?? 0),
        );
        this.loading = false;
        this._cd.markForCheck();
      },
      error: () => {
        this.loading = false;
        this._cd.markForCheck();
      },
    });
  }

  openCreate(): void {
    this._dialog
      .open(PatronCategoryDialog, {
        width: '560px',
        maxWidth: '100vw',
        data: { theaterId: this.theaterId, seatTypes: this.seatTypes, category: null },
      })
      .afterClosed()
      .subscribe((saved) => {
        if (saved) {
          this._load();
        }
      });
  }

  edit(row: Dto): void {
    this._dialog
      .open(PatronCategoryDialog, {
        width: '560px',
        maxWidth: '100vw',
        data: { theaterId: this.theaterId, seatTypes: this.seatTypes, category: row },
      })
      .afterClosed()
      .subscribe((saved) => {
        if (saved) {
          this._load();
        }
      });
  }

  delete(row: Dto): void {
    this._dialogService
      .openConfirmDialog({ message: 'common.confirmDelete' })
      .afterClosed()
      .subscribe((confirmed) => {
        if (confirmed) {
          this._deleteConfirmed(row.id!);
        }
      });
  }

  private _deleteConfirmed(id: string): void {
    this._store.dispatch(showLoading());
    this._svc
      .deletePatronCategory(id)
      .subscribe({
        next: () => {
          this._store.dispatch(showSuccess({}));
          this._load();
        },
        error: (error) => this._store.dispatch(showException({ error })),
      })
      .add(() => this._store.dispatch(hideLoading()));
  }
}
