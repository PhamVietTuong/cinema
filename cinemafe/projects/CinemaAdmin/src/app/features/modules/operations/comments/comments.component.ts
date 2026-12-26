import { Component, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { TranslateService, TranslatePipe } from '@ngx-translate/core';
import {
  CinemaServiceAgent,
  BaseTableComponent,
  TablePage,
  TableSearchCriteria,
  DialogService,
  ToastService,
  showLoading,
  hideLoading,
  showSuccess,
  showException,
} from 'CinemaLib';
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
import { NgClass, DatePipe } from '@angular/common';
import { MatIconButton } from '@angular/material/button';
import { MatTooltip } from '@angular/material/tooltip';
import { MatIcon } from '@angular/material/icon';
import { EmptyStateComponent } from '../../../../../../../CinemaLib/src/lib/components/empty-state/empty-state.component';
import { MatPaginator } from '@angular/material/paginator';

type Dto = CinemaServiceAgent.CommentModerationDTO;

@Component({
  selector: 'app-comments',
  templateUrl: './comments.component.html',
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
    NgClass,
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
  ],
})
export class CommentsModerationComponent extends BaseTableComponent<Dto> {
  private _svc = inject(CinemaServiceAgent.HttpService);
  private _dialogService = inject(DialogService);
  private _toast = inject(ToastService);
  private _translate = inject(TranslateService);

  protected override _createSearchForm(): void {
    this.searchForm = this._formBuilder.group({ approved: [''] });
  }

  protected _search(criteria: TableSearchCriteria): Observable<TablePage<Dto>> {
    return this._svc.getCommentsForModeration(
      CinemaServiceAgent.PagingSearchDTO.fromJS({
        pageIndex: criteria.pageIndex,
        pageSize: criteria.pageSize,
        filters: criteria.filters,
      }),
    );
  }

  /** Approve (show) or hide a comment, then reload the current page. */
  moderate(id?: string, approved?: boolean): void {
    if (!id) {
      return;
    }
    this._svc
      .moderateComment(
        CinemaServiceAgent.ModerateCommentRequest.fromJS({ commentId: id, approved }),
      )
      .subscribe({
        next: () => {
          this._toast.success(
            this._translate.instant(approved ? 'comments.approveSuccess' : 'comments.hideSuccess'),
          );
          this.triggerSearch();
        },
        error: (e) => {
          this._toast.error(this._err(e, this._translate.instant('comments.moderateFailed')));
        },
      });
  }

  delete(id?: string): void {
    if (!id) {
      return;
    }
    this._dialogService
      .openConfirmDialog({ message: 'comments.confirmDelete' })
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
      .deleteComment(CinemaServiceAgent.DeleteCommentRequest.fromJS({ commentId: id }))
      .subscribe({
        next: () => {
          this._store.dispatch(showSuccess({}));
          this.triggerSearch();
        },
        error: (error) => this._store.dispatch(showException({ error })),
      })
      .add(() => this._store.dispatch(hideLoading()));
  }

  private _err(e: unknown, fallback: string): string {
    const x = (e as { error?: { error?: string; message?: string } | string } | null | undefined)
      ?.error;
    if (typeof x === 'string') {
      return x || fallback;
    }
    return x?.error || x?.message || fallback;
  }
}
