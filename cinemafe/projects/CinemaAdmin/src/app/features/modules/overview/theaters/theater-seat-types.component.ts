import { Component, Input, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { MatDialog } from '@angular/material/dialog';
import { CinemaServiceAgent, BaseTableComponent, TablePage, TableSearchCriteria } from 'CinemaLib';
import { SeatTypeDialog } from './seat-type.dialog';

type Dto = CinemaServiceAgent.SeatTypeDTO;

/** Seat-type management scoped to a single theater. Every theater has exactly Standard + Double,
 * seeded on theater creation — this tab is edit-only (Name/Description/Color), no create/delete. */
@Component({
  standalone: false,
  selector: 'app-theater-seat-types',
  templateUrl: './theater-seat-types.component.html',
  styleUrls: ['./theater-catalog-tab.scss'],
})
export class TheaterSeatTypesComponent extends BaseTableComponent<Dto> {
  private _svc = inject(CinemaServiceAgent.HttpService);
  private _dialog = inject(MatDialog);

  @Input({ required: true }) theaterId!: string;

  protected override _createSearchForm(): void {
    this.searchForm = this._formBuilder.group({});
  }

  protected _search(criteria: TableSearchCriteria): Observable<TablePage<Dto>> {
    return this._svc.getSeatTypes(
      CinemaServiceAgent.PagingSearchDTO.fromJS({
        pageIndex: criteria.pageIndex,
        pageSize: criteria.pageSize,
        filters: criteria.filters,
      }),
    );
  }

  protected override _extraFilters(): Record<string, unknown> {
    return { theaterId: this.theaterId };
  }

  protected override _searchStateKey(): string {
    return this._router.url + '#seatTypes';
  }

  edit(item: Dto): void {
    this._dialog
      .open(SeatTypeDialog, {
        width: '560px',
        maxWidth: '100vw',
        data: { theaterId: this.theaterId, seatType: item },
      })
      .afterClosed()
      .subscribe((saved) => {
        if (saved) {
          this.triggerSearch();
        }
      });
  }
}
