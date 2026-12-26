import { Component, inject } from '@angular/core';
import { ADMIN_LIST_UI } from '../../../../shared/admin-ui';
import { Observable } from 'rxjs';
import { MatDialog } from '@angular/material/dialog';
import {
  CinemaServiceAgent,
  BaseTableComponent,
  TablePage,
  TableSearchCriteria,
  LookupCacheService,
} from 'CinemaLib';
import { TheaterDialog } from './theater.dialog';

type Dto = CinemaServiceAgent.TheaterDTO;

@Component({
  selector: 'app-theaters-management',
  templateUrl: './theaters-management.component.html',
  imports: [...ADMIN_LIST_UI],
})
export class TheatersManagementComponent extends BaseTableComponent<Dto> {
  private _svc = inject(CinemaServiceAgent.HttpService);
  private _dialog = inject(MatDialog);

  private readonly _lookup = inject(LookupCacheService);

  protected override _createSearchForm(): void {
    this.searchForm = this._formBuilder.group({ name: [''], city: [''] });
  }

  protected _search(criteria: TableSearchCriteria): Observable<TablePage<Dto>> {
    return this._svc.getTheaters(
      CinemaServiceAgent.PagingSearchDTO.fromJS({
        pageIndex: criteria.pageIndex,
        pageSize: criteria.pageSize,
        filters: criteria.filters,
      }),
    );
  }

  openCreate(): void {
    this._dialog
      .open(TheaterDialog, { width: '560px', maxWidth: '100vw', data: { theater: null } })
      .afterClosed()
      .subscribe((saved) => {
        if (saved) {
          this._lookup.invalidate('theaters');
          this.triggerSearch();
        }
      });
  }

  edit(item: Dto): void {
    this._dialog
      .open(TheaterDialog, { width: '560px', maxWidth: '100vw', data: { theater: item } })
      .afterClosed()
      .subscribe((saved) => {
        if (saved) {
          this._lookup.invalidate('theaters');
          this.triggerSearch();
        }
      });
  }

  openDetail(item: Dto): void {
    this._router.navigate(['/theaters', item.id]);
  }
}
