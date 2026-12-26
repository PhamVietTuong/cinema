import { Component, inject } from '@angular/core';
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
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { MatCard, MatCardContent } from '@angular/material/card';
import { ReactiveFormsModule } from '@angular/forms';
import { MatFormField, MatLabel } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import {
  DatatableComponent,
  DataTableColumnDirective,
  DataTableColumnCellDirective,
  DatatableFooterDirective,
  DataTableFooterTemplateDirective,
  DatatablePagerComponent,
} from '@swimlane/ngx-datatable';
import { MatTooltip } from '@angular/material/tooltip';
import { EmptyStateComponent } from '../../../../../../../CinemaLib/src/lib/components/empty-state/empty-state.component';
import { MatPaginator } from '@angular/material/paginator';
import { TranslatePipe } from '@ngx-translate/core';

type Dto = CinemaServiceAgent.TheaterDTO;

@Component({
  selector: 'app-theaters-management',
  templateUrl: './theaters-management.component.html',
  imports: [
    MatButton,
    MatIcon,
    MatCard,
    MatCardContent,
    ReactiveFormsModule,
    MatFormField,
    MatLabel,
    MatInput,
    DatatableComponent,
    DataTableColumnDirective,
    DataTableColumnCellDirective,
    MatIconButton,
    MatTooltip,
    DatatableFooterDirective,
    DataTableFooterTemplateDirective,
    DatatablePagerComponent,
    EmptyStateComponent,
    MatPaginator,
    TranslatePipe,
  ],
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
