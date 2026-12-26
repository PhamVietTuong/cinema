import { Component, inject } from '@angular/core';
import { ADMIN_LIST_UI } from '../../../../shared/admin-ui';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { MatDialog } from '@angular/material/dialog';
import {
  IdentityServiceAgent,
  UserRole,
  UserRoles,
  BaseTableComponent,
  TablePage,
  TableSearchCriteria,
  DialogService,
  showLoading,
  hideLoading,
  showSuccess,
  showException,
} from 'CinemaLib';
import { UserDialog } from './user.dialog';

interface UserRow {
  id?: string;
  dto: IdentityServiceAgent.UserDTO;
  name: string;
  email: string;
  phone: string;
  role: UserRole;
  active: boolean;
  joined: string;
  theaterName: string;
}

@Component({
  selector: 'app-users-management',
  templateUrl: './users-management.component.html',
  imports: [...ADMIN_LIST_UI],
})
export class UsersManagementComponent extends BaseTableComponent<UserRow> {
  private _identity = inject(IdentityServiceAgent.HttpService);
  private _dialog = inject(MatDialog);
  private _dialogService = inject(DialogService);

  readonly UserRole = UserRole;
  readonly roles: UserRole[] = [UserRole.Admin, UserRole.TheaterStaff, UserRole.Customer];

  protected override _createSearchForm(): void {
    this.searchForm = this._formBuilder.group({ search: [''], role: [''] });
  }

  protected _search(criteria: TableSearchCriteria): Observable<TablePage<UserRow>> {
    return this._identity
      .getUsers(
        IdentityServiceAgent.PagingSearchDTO.fromJS({
          pageIndex: criteria.pageIndex,
          pageSize: criteria.pageSize,
          filters: criteria.filters,
        }),
      )
      .pipe(
        map((r) => ({
          results: (r.results ?? []).map((u) => this._toRow(u)),
          totalCount: r.totalCount,
        })),
      );
  }

  private _toRow(u: IdentityServiceAgent.UserDTO): UserRow {
    return {
      id: u.id,
      dto: u,
      name: u.name ?? '',
      email: u.email ?? '',
      phone: u.phone ?? '',
      role: this._toRole(u.userTypeName),
      active:
        (u.status ?? IdentityServiceAgent.UserStatus.Active) ===
        IdentityServiceAgent.UserStatus.Active,
      joined: u.creationTime ? new Date(u.creationTime).toLocaleDateString('vi-VN') : '',
      theaterName: u.theaterName ?? '',
    };
  }

  private _toRole(userTypeName?: string): UserRole {
    switch (userTypeName) {
      case UserRoles.Admin:
        return UserRole.Admin;
      case UserRoles.TheaterStaff:
        return UserRole.TheaterStaff;
      default:
        return UserRole.Customer;
    }
  }

  openCreate(): void {
    this._dialog
      .open(UserDialog, { width: '560px', maxWidth: '100vw', data: { user: null } })
      .afterClosed()
      .subscribe((saved) => {
        if (saved) {
          this.triggerSearch();
        }
      });
  }

  edit(row: UserRow): void {
    this._dialog
      .open(UserDialog, { width: '560px', maxWidth: '100vw', data: { user: row.dto } })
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
    this._identity
      .deleteUser(id)
      .subscribe({
        next: () => {
          this._store.dispatch(showSuccess({}));
          this.triggerSearch();
        },
        error: (error) => this._store.dispatch(showException({ error })),
      })
      .add(() => this._store.dispatch(hideLoading()));
  }

  initials(name: string): string {
    const parts = name.trim().split(/\s+/);
    return ((parts[0]?.[0] ?? '') + (parts[parts.length - 1]?.[0] ?? '')).toUpperCase();
  }
}
