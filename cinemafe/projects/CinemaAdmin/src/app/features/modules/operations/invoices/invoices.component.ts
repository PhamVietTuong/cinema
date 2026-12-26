import { Component, OnInit, inject } from '@angular/core';
import { ADMIN_LIST_UI } from '../../../../shared/admin-ui';
import { Observable } from 'rxjs';
import { MatDialog } from '@angular/material/dialog';
import {
  CinemaServiceAgent,
  BaseTableComponent,
  TablePage,
  TableSearchCriteria,
  DialogService,
  InvoiceStatusValues,
  LookupCacheService,
  showLoading,
  hideLoading,
  showSuccess,
  showException,
} from 'CinemaLib';
import { InvoiceStatusDialog } from './invoice-status.dialog';
import { StatusPillComponent } from 'CinemaLib';

type Dto = CinemaServiceAgent.InvoiceAdminDTO;

@Component({
  selector: 'app-invoices',
  templateUrl: './invoices.component.html',
  imports: [...ADMIN_LIST_UI, StatusPillComponent],
})
export class InvoicesManagementComponent extends BaseTableComponent<Dto> implements OnInit {
  private _svc = inject(CinemaServiceAgent.HttpService);
  private _dialog = inject(MatDialog);
  private _dialogService = inject(DialogService);

  readonly InvoiceStatus = CinemaServiceAgent.InvoiceStatus;
  // `name` holds an i18n key; the template pipes it through `translate`.
  readonly statuses = InvoiceStatusValues;
  theaters: CinemaServiceAgent.TheaterDTO[] = [];
  private readonly _lookup = inject(LookupCacheService);

  override ngOnInit(): void {
    super.ngOnInit();
    this._lookup.theaters().subscribe((r) => {
      this.theaters = r.results ?? [];
      this._cd.markForCheck();
    });
  }

  protected override _createSearchForm(): void {
    this.searchForm = this._formBuilder.group({ status: [''], theaterId: [''] });
  }

  protected _search(criteria: TableSearchCriteria): Observable<TablePage<Dto>> {
    return this._svc.getInvoices(
      CinemaServiceAgent.PagingSearchDTO.fromJS({
        pageIndex: criteria.pageIndex,
        pageSize: criteria.pageSize,
        filters: criteria.filters,
      }),
    );
  }

  edit(item: Dto): void {
    this._dialog
      .open(InvoiceStatusDialog, { width: '560px', maxWidth: '100vw', data: { invoice: item } })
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
      .deleteInvoice(id)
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
