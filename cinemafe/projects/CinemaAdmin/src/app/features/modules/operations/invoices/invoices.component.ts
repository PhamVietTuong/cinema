import { Component, OnInit, inject } from '@angular/core';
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
import { MatCard, MatCardContent } from '@angular/material/card';
import { ReactiveFormsModule } from '@angular/forms';
import { MatFormField, MatLabel } from '@angular/material/form-field';
import { MatSelect, MatOption } from '@angular/material/select';
import {
  DatatableComponent,
  DataTableColumnDirective,
  DataTableColumnCellDirective,
  DatatableFooterDirective,
  DataTableFooterTemplateDirective,
  DatatablePagerComponent,
} from '@swimlane/ngx-datatable';
import { StatusPillComponent } from '../../../../../../../CinemaLib/src/lib/components/status-pill/status-pill.component';
import { MatIconButton } from '@angular/material/button';
import { MatTooltip } from '@angular/material/tooltip';
import { MatIcon } from '@angular/material/icon';
import { EmptyStateComponent } from '../../../../../../../CinemaLib/src/lib/components/empty-state/empty-state.component';
import { MatPaginator } from '@angular/material/paginator';
import { DatePipe } from '@angular/common';
import { TranslatePipe } from '@ngx-translate/core';
import { VndPipe } from '../../../../../../../CinemaLib/src/lib/pipes/vnd.pipe';

type Dto = CinemaServiceAgent.InvoiceAdminDTO;

@Component({
  selector: 'app-invoices',
  templateUrl: './invoices.component.html',
  imports: [
    MatCard,
    MatCardContent,
    ReactiveFormsModule,
    MatFormField,
    MatLabel,
    MatSelect,
    MatOption,
    DatatableComponent,
    DataTableColumnDirective,
    DataTableColumnCellDirective,
    StatusPillComponent,
    MatIconButton,
    MatTooltip,
    MatIcon,
    DatatableFooterDirective,
    DataTableFooterTemplateDirective,
    DatatablePagerComponent,
    EmptyStateComponent,
    MatPaginator,
    DatePipe,
    TranslatePipe,
    VndPipe,
  ],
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
