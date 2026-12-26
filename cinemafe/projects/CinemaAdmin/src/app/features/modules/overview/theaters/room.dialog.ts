import { Component, inject } from '@angular/core';
import { ADMIN_UI } from '../../../../shared/admin-ui';
import { FormBuilder, FormGroup, Validators } from '@angular/forms';
import { Store } from '@ngrx/store';
import { MatDialogRef, MAT_DIALOG_DATA } from '@angular/material/dialog';
import {
  CinemaServiceAgent,
  RoomStatusValues,
  showLoading,
  hideLoading,
  showSuccess,
  showException,
} from 'CinemaLib';

type Dto = CinemaServiceAgent.RoomDTO;

export interface RoomDialogData {
  theaterId: string;
  room: Dto | null;
  roomTypes: CinemaServiceAgent.RoomTypeDTO[];
}

/** Create/edit form for a room, opened via MatDialog. Resolves `true` on save, `false` on cancel. */
@Component({
  selector: 'app-room-dialog',
  templateUrl: './room.dialog.html',
  imports: [...ADMIN_UI],
})
export class RoomDialog {
  private _svc = inject(CinemaServiceAgent.HttpService);
  private _fb = inject(FormBuilder);
  private _store = inject(Store);
  private _dialogRef = inject<MatDialogRef<RoomDialog, boolean>>(MatDialogRef);
  data = inject<RoomDialogData>(MAT_DIALOG_DATA);

  readonly editingId: string | null;
  readonly statuses = RoomStatusValues;
  form: FormGroup;

  constructor() {
    const data = this.data;

    this.editingId = data.room?.id ?? null;
    this.form = this._fb.group({
      name: [data.room?.name ?? '', Validators.required],
      roomTypeId: [data.room?.roomTypeId ?? '', Validators.required],
      totalRows: [data.room?.totalRows ?? 1, [Validators.required, Validators.min(1)]],
      totalColumns: [data.room?.totalColumns ?? 1, [Validators.required, Validators.min(1)]],
      status: [data.room?.status ?? CinemaServiceAgent.RoomStatus.Active, Validators.required],
    });
  }

  save(): void {
    if (!this.form.valid) {
      this.form.markAllAsTouched();
      return;
    }
    const v = this.form.value;
    const obs = this.editingId
      ? this._svc.updateRoom(
          CinemaServiceAgent.UpdateRoomRequest.fromJS({
            ...v,
            id: this.editingId,
            theaterId: this.data.theaterId,
          }),
        )
      : this._svc.createRoom(
          CinemaServiceAgent.CreateRoomRequest.fromJS({ ...v, theaterId: this.data.theaterId }),
        );

    this._store.dispatch(showLoading());
    obs
      .subscribe({
        next: () => {
          this._store.dispatch(showSuccess({}));
          this._dialogRef.close(true);
        },
        error: (error) => this._store.dispatch(showException({ error })),
      })
      .add(() => this._store.dispatch(hideLoading()));
  }

  cancel(): void {
    this._dialogRef.close(false);
  }
}
