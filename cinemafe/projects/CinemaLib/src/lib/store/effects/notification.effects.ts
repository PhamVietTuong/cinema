import { Injectable, inject } from '@angular/core';
import { filter, map, tap } from 'rxjs/operators';
import { Actions, createEffect, ofType } from '@ngrx/effects';
import { MatSnackBar } from '@angular/material/snack-bar';
import { SnackBarComponent } from '../../components/snackbar';
import { rawApiErrorMessage, translateApiError } from '../../services/api-error';
import * as NotificationActions from '../actions/notification.actions';

@Injectable()
export class NotificationEffects {
  private _actions$ = inject(Actions);
  private _matSnackBar = inject(MatSnackBar);

  private _commonConfig = {
    duration: 3000,
    verticalPosition: 'top' as const,
  };

  showSuccess$ = createEffect(() =>
    this._actions$.pipe(
      ofType(NotificationActions.showSuccess),
      map(action => action.message),
      tap(message =>
        this._matSnackBar.openFromComponent(SnackBarComponent, {
          ...this._commonConfig,
          data: { message: message || 'Thành công.', className: 'success' },
        })
      )
    ), { dispatch: false }
  );

  showError$ = createEffect(() =>
    this._actions$.pipe(
      ofType(NotificationActions.showError),
      map(action => action.message),
      tap(message =>
        this._matSnackBar.openFromComponent(SnackBarComponent, {
          ...this._commonConfig,
          data: { message: message || 'Đã xảy ra lỗi.', className: 'error' },
        })
      )
    ), { dispatch: false }
  );

  showException$ = createEffect(() =>
    this._actions$.pipe(
      ofType(NotificationActions.showException),
      map(action => action.error),
      // The error interceptor already toasts (or redirects for) these: a bare 401 means the session ended and it
      // signed the user out; a bare 403 (no message body) already got the "no permission" toast.
      // A second generic "unexpected server error" toast on top of them is noise (and would replace the specific one).
      filter((error: unknown) => {
        const status = (error as { status?: number } | null | undefined)?.status;
        return !((status === 401 || status === 403) && rawApiErrorMessage(error) === null);
      }),
      tap((error: unknown) =>
        this._matSnackBar.openFromComponent(SnackBarComponent, {
          ...this._commonConfig,
          data: {
            message: this._errorMessage(error),
            className: 'error',
          },
        })
      )
    ), { dispatch: false }
  );

  /** Pulls a readable message out of an NSwag ApiException body ({ error | Message | message }), never raw JSON. */
  private _errorMessage(error: unknown): string {
    const fallback = 'Đã xảy ra lỗi.';
    if (!error) {
      return fallback;
    }
    const e = error as { isApiException?: boolean; response?: string; message?: string };
    if (e.isApiException) {
      try {
        const body = JSON.parse(e.response ?? '');
        return translateApiError(body.Message || body.message || body.error || e.response || fallback);
      } catch {
        return translateApiError(e.response || e.message || fallback);
      }
    }
    return translateApiError(typeof error === 'string' ? error : (e.message || fallback));
  }
}
