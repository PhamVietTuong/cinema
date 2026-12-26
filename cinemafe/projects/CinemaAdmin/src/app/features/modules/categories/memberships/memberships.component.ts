import { Component, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { MatDialog } from '@angular/material/dialog';
import {
  CinemaServiceAgent,
  BaseTableComponent,
  TablePage,
  TableSearchCriteria,
  DialogService,
  showLoading,
  hideLoading,
  showSuccess,
  showException,
  LookupCacheService,
} from 'CinemaLib';
import { MembershipDialog } from './membership.dialog';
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

type Dto = CinemaServiceAgent.MemberShipDTO;

@Component({
  selector: 'app-memberships',
  templateUrl: './memberships.component.html',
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
export class MembershipsManagementComponent extends BaseTableComponent<Dto> {
  private _svc = inject(CinemaServiceAgent.HttpService);
  private _dialog = inject(MatDialog);
  private _dialogService = inject(DialogService);

  private readonly _lookup = inject(LookupCacheService);

  protected override _createSearchForm(): void {
    this.searchForm = this._formBuilder.group({ name: [''], minPoints: [''] });
  }

  protected _search(criteria: TableSearchCriteria): Observable<TablePage<Dto>> {
    return this._svc.getMemberShips(
      CinemaServiceAgent.PagingSearchDTO.fromJS({
        pageIndex: criteria.pageIndex,
        pageSize: criteria.pageSize,
        filters: criteria.filters,
      }),
    );
  }

  openCreate(): void {
    this._dialog
      .open(MembershipDialog, { width: '560px', maxWidth: '100vw', data: { membership: null } })
      .afterClosed()
      .subscribe((saved) => {
        if (saved) {
          this._lookup.invalidate('memberships');
          this.triggerSearch();
        }
      });
  }

  edit(item: Dto): void {
    this._dialog
      .open(MembershipDialog, { width: '560px', maxWidth: '100vw', data: { membership: item } })
      .afterClosed()
      .subscribe((saved) => {
        if (saved) {
          this._lookup.invalidate('memberships');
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
      .deleteMemberShip(id)
      .subscribe({
        next: () => {
          this._store.dispatch(showSuccess({}));
          this._lookup.invalidate('memberships');
          this.triggerSearch();
        },
        error: (error) => this._store.dispatch(showException({ error })),
      })
      .add(() => this._store.dispatch(hideLoading()));
  }
}
