import { Component, inject } from '@angular/core';
import { Observable } from 'rxjs';
import {
  AUDIT_LOG_FILTER_FIELDS,
  BaseTableComponent,
  TablePage,
  TableSearchCriteria,
  CinemaServiceAgent,
  FilterBarField,
  LookupCacheService,
} from 'CinemaLib';
import { FilterBarComponent } from '../../../../../../../CinemaLib/src/lib/components/filter-bar/filter-bar.component';
import { MatCard, MatCardContent } from '@angular/material/card';
import {
  DatatableComponent,
  DataTableColumnDirective,
  DataTableColumnCellDirective,
  DatatableFooterDirective,
  DataTableFooterTemplateDirective,
  DatatablePagerComponent,
} from '@swimlane/ngx-datatable';
import { StatusPillComponent } from '../../../../../../../CinemaLib/src/lib/components/status-pill/status-pill.component';
import { EmptyStateComponent } from '../../../../../../../CinemaLib/src/lib/components/empty-state/empty-state.component';
import { MatPaginator } from '@angular/material/paginator';
import { DecimalPipe, DatePipe } from '@angular/common';
import { TranslatePipe } from '@ngx-translate/core';
import { ServerUtcPipe } from '../../../../../../../CinemaLib/src/lib/pipes/server-utc.pipe';

type Dto = CinemaServiceAgent.AuditLogDTO;

/**
 * Read-only audit trail across every theater (unlike CinemaStaff's version, which is scoped to the
 * topbar's current theater). Shares AUDIT_LOG_FILTER_FIELDS (action/date range) with Staff and adds
 * a theater filter, since an Admin isn't pinned to one theater.
 */
@Component({
  selector: 'app-audit-log',
  templateUrl: './audit-log.component.html',
  imports: [
    FilterBarComponent,
    MatCard,
    DatatableComponent,
    DataTableColumnDirective,
    DataTableColumnCellDirective,
    StatusPillComponent,
    DatatableFooterDirective,
    DataTableFooterTemplateDirective,
    DatatablePagerComponent,
    MatCardContent,
    EmptyStateComponent,
    MatPaginator,
    DecimalPipe,
    DatePipe,
    TranslatePipe,
    ServerUtcPipe,
  ],
})
export class AuditLogManagementComponent extends BaseTableComponent<Dto> {
  private _svc = inject(CinemaServiceAgent.HttpService);

  override pageSize = 20;
  private readonly _lookup = inject(LookupCacheService);

  filterFields: FilterBarField[] = [
    { key: 'theaterId', type: 'select', labelKey: 'auditLog.theater', options: [] },
    ...AUDIT_LOG_FILTER_FIELDS,
  ];

  override ngOnInit(): void {
    super.ngOnInit();
    this._lookup.theaters().subscribe((r) => {
      const theaters = r.results ?? [];
      this.filterFields = [
        {
          key: 'theaterId',
          type: 'select',
          labelKey: 'auditLog.theater',
          options: theaters.map((t) => ({ value: t.id ?? '', label: t.name ?? '' })),
        },
        ...AUDIT_LOG_FILTER_FIELDS,
      ];
      this._cd.markForCheck();
    });
  }

  protected override _createSearchForm(): void {
    this.searchForm = this._formBuilder.group({
      theaterId: [''],
      action: [''],
      from: [''],
      to: [''],
    });
  }

  protected _search(criteria: TableSearchCriteria): Observable<TablePage<Dto>> {
    return this._svc.getAuditLog(
      CinemaServiceAgent.PagingSearchDTO.fromJS({
        pageIndex: criteria.pageIndex,
        pageSize: criteria.pageSize,
        filters: criteria.filters,
      }),
    );
  }
}
