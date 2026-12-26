import { Component, inject } from '@angular/core';
import { ADMIN_LIST_UI } from '../../../../shared/admin-ui';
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
import { FilterBarComponent } from 'CinemaLib';
import { StatusPillComponent } from 'CinemaLib';

type Dto = CinemaServiceAgent.AuditLogDTO;

/**
 * Read-only audit trail across every theater (unlike CinemaStaff's version, which is scoped to the
 * topbar's current theater). Shares AUDIT_LOG_FILTER_FIELDS (action/date range) with Staff and adds
 * a theater filter, since an Admin isn't pinned to one theater.
 */
@Component({
  selector: 'app-audit-log',
  templateUrl: './audit-log.component.html',
  imports: [...ADMIN_LIST_UI, FilterBarComponent, StatusPillComponent],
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
