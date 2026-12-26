import { Component, inject } from '@angular/core';
import { ADMIN_LIST_UI } from '../../../../shared/admin-ui';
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
} from 'CinemaLib';
import { NewsDialog } from './news.dialog';

type Dto = CinemaServiceAgent.NewsDTO;

@Component({
  selector: 'app-news',
  templateUrl: './news.component.html',
  imports: [...ADMIN_LIST_UI],
})
export class NewsManagementComponent extends BaseTableComponent<Dto> {
  private _svc = inject(CinemaServiceAgent.HttpService);
  private _dialog = inject(MatDialog);
  private _dialogService = inject(DialogService);

  protected override _createSearchForm(): void {
    this.searchForm = this._formBuilder.group({ title: [''], author: [''], isPublished: [''] });
  }

  protected _search(criteria: TableSearchCriteria): Observable<TablePage<Dto>> {
    return this._svc.getNewsList(
      CinemaServiceAgent.PagingSearchDTO.fromJS({
        pageIndex: criteria.pageIndex,
        pageSize: criteria.pageSize,
        filters: criteria.filters,
      }),
    );
  }

  openCreate(): void {
    this._dialog
      .open(NewsDialog, { width: '800px', maxWidth: '100vw', data: { news: null } })
      .afterClosed()
      .subscribe((saved) => {
        if (saved) {
          this.triggerSearch();
        }
      });
  }

  edit(item: Dto): void {
    this._dialog
      .open(NewsDialog, { width: '800px', maxWidth: '100vw', data: { news: item } })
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
      .deleteNews(id)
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
