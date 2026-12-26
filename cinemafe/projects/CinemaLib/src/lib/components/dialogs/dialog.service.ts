import { Injectable, inject } from '@angular/core';
import { MatDialog, MatDialogConfig, MatDialogRef } from '@angular/material/dialog';
import { ConfirmDialog, ConfirmDialogData } from './confirm.dialog';
import { ReasonDialogComponent, ReasonDialogData, ReasonDialogResult } from './reason.dialog';
import { TrailerDialogComponent, TrailerDialogData } from './trailer.dialog';

/** Drives the panel's accent colour for a given dialog (e.g. warn-tinted for a destructive confirm). */
export enum SeverityEnum {
  INFO = 'Info',
  WARN = 'Warn',
  ERROR = 'Error',
}

/** Opens the library's shared, concise dialogs (confirm, ...) so pages don't each roll their own. */
@Injectable({ providedIn: 'root' })
export class DialogService {
  private _matDialog = inject(MatDialog);

  openConfirmDialog(
    data: ConfirmDialogData,
    config?: MatDialogConfig,
  ): MatDialogRef<ConfirmDialog, boolean> {
    return this._matDialog.open(ConfirmDialog, {
      width: '400px',
      panelClass: SeverityEnum.WARN,
      ...config,
      data,
    });
  }

  /** Confirm/reject/receive-with-reason dialog; resolves a ReasonDialogResult, or undefined on cancel. */
  openReasonDialog(
    data: ReasonDialogData,
    config?: MatDialogConfig,
  ): MatDialogRef<ReasonDialogComponent, ReasonDialogResult | undefined> {
    return this._matDialog.open(ReasonDialogComponent, {
      width: '520px',
      maxWidth: '95vw',
      ...config,
      data,
    });
  }

  /** Plays a movie's trailer. Fades/scales in and out (Material's built-in dialog animation). */
  openTrailerDialog(
    data: TrailerDialogData,
    config?: MatDialogConfig,
  ): MatDialogRef<TrailerDialogComponent, void> {
    return this._matDialog.open(TrailerDialogComponent, {
      width: '960px',
      maxWidth: '95vw',
      panelClass: 'cl-trailer-dialog',
      enterAnimationDuration: '200ms',
      exitAnimationDuration: '200ms',
      ...config,
      data,
    });
  }
}
