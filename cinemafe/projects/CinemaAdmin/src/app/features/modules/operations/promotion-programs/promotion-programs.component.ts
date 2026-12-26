import { Component, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { MatDialog } from '@angular/material/dialog';
import { TranslateService, TranslatePipe } from '@ngx-translate/core';
import {
  CinemaServiceAgent,
  BaseTableComponent,
  TablePage,
  TableSearchCriteria,
  DialogService,
  PromotionMechanicValues,
  PromotionEligibilityValues,
  showLoading,
  hideLoading,
  showSuccess,
  showException,
} from 'CinemaLib';
import { PromotionProgramDialog } from './promotion-program.dialog';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { MatCard, MatCardContent } from '@angular/material/card';
import { ReactiveFormsModule } from '@angular/forms';
import { MatFormField, MatLabel } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { MatSelect, MatOption } from '@angular/material/select';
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
import { DatePipe } from '@angular/common';

type Dto = CinemaServiceAgent.PromotionProgramDTO;

@Component({
  selector: 'app-promotion-programs',
  templateUrl: './promotion-programs.component.html',
  imports: [
    MatButton,
    MatIcon,
    MatCard,
    MatCardContent,
    ReactiveFormsModule,
    MatFormField,
    MatLabel,
    MatInput,
    MatSelect,
    MatOption,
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
    DatePipe,
    TranslatePipe,
  ],
})
export class PromotionProgramsManagementComponent extends BaseTableComponent<Dto> {
  private _svc = inject(CinemaServiceAgent.HttpService);
  private _dialog = inject(MatDialog);
  private _dialogService = inject(DialogService);
  private _translate = inject(TranslateService);

  protected override _createSearchForm(): void {
    this.searchForm = this._formBuilder.group({ keyword: [''], isPublished: [''] });
  }

  protected _search(criteria: TableSearchCriteria): Observable<TablePage<Dto>> {
    return this._svc.getPromotionPrograms(
      CinemaServiceAgent.PagingSearchDTO.fromJS({
        pageIndex: criteria.pageIndex,
        pageSize: criteria.pageSize,
        filters: criteria.filters,
      }),
    );
  }

  openCreate(): void {
    this._dialog
      .open(PromotionProgramDialog, { width: '820px', maxWidth: '95vw', data: { program: null } })
      .afterClosed()
      .subscribe((saved) => {
        if (saved) {
          this.triggerSearch();
        }
      });
  }

  edit(item: Dto): void {
    this._dialog
      .open(PromotionProgramDialog, { width: '820px', maxWidth: '95vw', data: { program: item } })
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

  mechanicName(value?: CinemaServiceAgent.PromotionMechanic): string {
    const key = PromotionMechanicValues.find((x) => x.value === value)?.name;
    return key ? this._translate.instant(key) : '—';
  }

  eligibilityName(value?: CinemaServiceAgent.PromotionEligibility): string {
    const key = PromotionEligibilityValues.find((x) => x.value === value)?.name;
    return key ? this._translate.instant(key) : '—';
  }

  /** Title with a leading "{CampaignName} - " stripped — the Campaign column already shows that name,
   * so the title shouldn't repeat it. */
  displayTitle(row: Dto): string {
    const title = row.title ?? '';
    if (row.campaignName && title.startsWith(`${row.campaignName} - `)) {
      return title.slice(row.campaignName.length + 3);
    }
    return title;
  }

  private _deleteConfirmed(id: string): void {
    this._store.dispatch(showLoading());
    this._svc
      .deletePromotionProgram(id)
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
