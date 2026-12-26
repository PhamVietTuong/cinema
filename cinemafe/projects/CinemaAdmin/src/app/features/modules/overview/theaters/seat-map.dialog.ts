import { Component, inject } from '@angular/core';
import { ChangeDetectorRef } from '@angular/core';
import {
  MatDialogRef,
  MAT_DIALOG_DATA,
  MatDialogTitle,
  MatDialogContent,
  MatDialogActions,
} from '@angular/material/dialog';
import { Store } from '@ngrx/store';
import {
  CinemaServiceAgent,
  DialogService,
  SeatCell,
  seatCellsByRow,
  showException,
} from 'CinemaLib';
import { CdkScrollable } from '@angular/cdk/scrolling';
import { EmptyStateComponent } from '../../../../../../../CinemaLib/src/lib/components/empty-state/empty-state.component';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { DragScrollDirective } from '../../../../../../../CinemaLib/src/lib/directives/drag-scroll.directive';
import { TranslatePipe } from '@ngx-translate/core';

/** One drawn box of the editor grid with its colour/label/title precomputed once per seat-map change. */
export interface SeatCellView {
  key: string;
  seat: CinemaServiceAgent.RoomSeatDTO;
  isAisle: boolean;
  isDouble: boolean;
  paired: boolean;
  label: string;
  color: string | null;
  name: string;
}

export interface SeatRowView {
  name: string;
  cells: SeatCellView[];
}

export interface SeatMapDialogData {
  theaterId: string;
  room: CinemaServiceAgent.RoomDTO;
}

/** Which action clicking a seat currently applies, picked from the palette at the top. */
type SeatTool = 'standard' | 'double' | 'aisle' | 'remove';

/** Seat-map editor for a room: grid resize, set each seat's type by picking a seat type at the top
 * (paint mode) then clicking seats to apply it. A seat has no stored kind of its own — Standard vs
 * Double is derived from whether it's paired: applying Double auto-pairs the seat with an adjacent
 * unpaired seat in the same row; applying Standard on a paired seat unpairs the whole group. Aisle
 * paints a non-bookable gap cell: it unpairs a double, and a double can never pair with an aisle.
 * Resolves `true` if the map was saved. */
@Component({
  selector: 'app-seat-map-dialog',
  templateUrl: './seat-map.dialog.html',
  styleUrl: './seat-map.dialog.scss',
  imports: [
    MatDialogTitle,
    CdkScrollable,
    MatDialogContent,
    EmptyStateComponent,
    MatButton,
    MatIcon,
    DragScrollDirective,
    MatDialogActions,
    MatIconButton,
    TranslatePipe,
  ],
})
export class SeatMapDialog {
  private _svc = inject(CinemaServiceAgent.HttpService);
  private _cdr = inject(ChangeDetectorRef);
  private _store = inject<Store<any>>(Store);
  private _dialogService = inject(DialogService);
  private _dialogRef = inject<MatDialogRef<SeatMapDialog, boolean>>(MatDialogRef);

  room: CinemaServiceAgent.RoomDTO;
  private _seats: CinemaServiceAgent.RoomSeatDTO[] = [];
  private _seatTypes: CinemaServiceAgent.SeatTypeDTO[] = [];
  private _rowViews: SeatRowView[] | null = null;
  private _seatCount = 0;

  get seats(): CinemaServiceAgent.RoomSeatDTO[] {
    return this._seats;
  }
  set seats(value: CinemaServiceAgent.RoomSeatDTO[]) {
    this._seats = value;
    this._rowViews = null;
  }
  get seatTypes(): CinemaServiceAgent.SeatTypeDTO[] {
    return this._seatTypes;
  }
  set seatTypes(value: CinemaServiceAgent.SeatTypeDTO[]) {
    this._seatTypes = value;
    this._rowViews = null;
  }
  seatsLoading = false;
  saving = false;
  resizing = false;
  removing = false;
  /** The tool currently selected at the top of the dialog; clicking a seat applies it. */
  activeTool: SeatTool = 'standard';
  /** Shown briefly when a seat can't be paired (no free adjacent seat in its row). */
  pairError = false;
  /** True once a save has actually persisted, so the dialog resolves `true` on close. */
  private _saved = false;

  constructor() {
    const data = inject<SeatMapDialogData>(MAT_DIALOG_DATA);

    this.room = data.room;
    this.seatsLoading = true;
    this._svc
      .getSeatTypes(
        CinemaServiceAgent.PagingSearchDTO.fromJS({
          pageIndex: 1,
          pageSize: 200,
          filters: { theaterId: data.theaterId },
        }),
      )
      .subscribe((r) => {
        this.seatTypes = (r.results ?? []).sort((a, b) => (a.kind ?? 0) - (b.kind ?? 0));
        this._cdr.markForCheck();
      });
    this._svc.getRoomSeatMap(this.room.id!).subscribe({
      next: (r) => {
        this.seats = r ?? [];
        this.seatsLoading = false;
        this._cdr.markForCheck();
      },
      error: () => {
        this.seatsLoading = false;
        this._cdr.markForCheck();
      },
    });
  }

  close(): void {
    this._dialogRef.close(this._saved);
  }

  colorFor(seat: CinemaServiceAgent.RoomSeatDTO): string {
    return this.colorForKind(!!seat.isDouble);
  }

  colorForKind(isDouble: boolean): string {
    const kind = isDouble
      ? CinemaServiceAgent.SeatKind.Double
      : CinemaServiceAgent.SeatKind.Standard;
    return this.seatTypes.find((t) => t.kind === kind)?.color ?? '#8fa3bf';
  }

  nameFor(seat: CinemaServiceAgent.RoomSeatDTO): string {
    return this.seatTypeName(!!seat.isDouble);
  }

  /** The boxes to draw for a row: a double seat's two physical seats merge into one wide cell,
   * matching the customer-facing seat map. Click/pairing logic still acts on the physical seats. */
  cellsInRow(row: string): SeatCell<CinemaServiceAgent.RoomSeatDTO>[] {
    return seatCellsByRow(this.seats, row);
  }

  /** A double seat's two halves share one number (row-position numbering), computed live from the full
   * in-memory seat list so unsaved pairing edits renumber immediately, before Save. An aisle cell has
   * no number. */
  cellLabel(cell: SeatCell<CinemaServiceAgent.RoomSeatDTO>): string {
    if (cell.isAisle) {
      return '';
    }
    return `${cell.seats[0].rowName}${cell.position}`;
  }

  /** Seat count for the header, excluding aisle cells (they're not bookable seats). */
  get seatCount(): number {
    void this.rowViews;
    return this._seatCount;
  }

  /** Marks the memoized grid stale; call after any in-place edit of a seat (pairing, aisle). */
  private invalidateView(): void {
    this._rowViews = null;
  }

  /** The grid to draw, rebuilt only after the seats or seat types change. */
  get rowViews(): SeatRowView[] {
    if (this._rowViews) {
      return this._rowViews;
    }
    const byRow = new Map<string, CinemaServiceAgent.RoomSeatDTO[]>();
    let count = 0;
    for (const s of this._seats) {
      const name = s.rowName ?? '';
      const list = byRow.get(name);
      if (list) {
        list.push(s);
      } else {
        byRow.set(name, [s]);
      }
      if (!s.isAisle) {
        count++;
      }
    }
    this._seatCount = count;
    this._rowViews = [...byRow.entries()].map(([name, rowSeats]) => ({
      name,
      cells: seatCellsByRow(rowSeats, name).map((cell) => ({
        key: cell.key,
        seat: cell.seats[0],
        isAisle: cell.isAisle,
        isDouble: cell.isDouble,
        paired: !!cell.seats[0].seatGroupId,
        label: this.cellLabel(cell),
        color: cell.isAisle ? null : this.colorFor(cell.seats[0]),
        name: this.nameFor(cell.seats[0]),
      })),
    }));
    return this._rowViews;
  }

  trackRowView(_: number, row: SeatRowView): string {
    return row.name;
  }

  /** The theater's actual SeatType name for a kind (e.g. renamed to "Ghế VIP"), not a hardcoded
   * "Standard"/"Double" label — the seat-type menu must reflect what the admin configured. */
  seatTypeName(isDouble: boolean): string {
    const kind = isDouble
      ? CinemaServiceAgent.SeatKind.Double
      : CinemaServiceAgent.SeatKind.Standard;
    return this.seatTypes.find((t) => t.kind === kind)?.name ?? '';
  }

  // ── Grid resize: add/remove rows or columns, preserving existing seats ──────────
  addRow(): void {
    this.resizeGrid(1, 0);
  }
  removeRow(): void {
    this.resizeGrid(-1, 0);
  }
  addColumn(): void {
    this.resizeGrid(0, 1);
  }
  removeColumn(): void {
    this.resizeGrid(0, -1);
  }

  private resizeGrid(rowDelta: number, colDelta: number): void {
    if (this.resizing) {
      return;
    }
    const totalRows = (this.room.totalRows ?? 0) + rowDelta;
    const totalColumns = (this.room.totalColumns ?? 0) + colDelta;
    if (totalRows < 1 || totalColumns < 1) {
      return;
    }

    this.resizing = true;
    this._svc
      .resizeRoomSeatGrid(
        CinemaServiceAgent.ResizeSeatGridRequest.fromJS({
          roomId: this.room.id,
          totalRows,
          totalColumns,
        }),
      )
      .subscribe({
        next: (seats) => {
          this.seats = seats ?? [];
          this.room.totalRows = totalRows;
          this.room.totalColumns = totalColumns;
          this.resizing = false;
          this._saved = true;
          this._cdr.markForCheck();
        },
        error: () => {
          this.resizing = false;
          this._cdr.markForCheck();
        },
      });
  }

  /** Click handler for a seat cell: applies whichever tool is currently active at the top. */
  onSeatClick(seat: CinemaServiceAgent.RoomSeatDTO): void {
    if (this.activeTool === 'remove') {
      this.confirmRemoveSeat(seat);
      return;
    }
    if (this.activeTool === 'aisle') {
      this.setAisle(seat);
      return;
    }
    this.setSeatKind(seat, this.activeTool === 'double');
  }

  /** Paints a cell as a non-bookable aisle: unpairs it from any double partner first. */
  private setAisle(seat: CinemaServiceAgent.RoomSeatDTO): void {
    this.pairError = false;
    if (seat.seatGroupId) {
      const gid = seat.seatGroupId;
      this.seats
        .filter((s) => s.seatGroupId === gid)
        .forEach((s) => {
          s.seatGroupId = undefined;
          s.isDouble = false;
        });
    }
    seat.isAisle = true;
    this.invalidateView();
  }

  /** Sets a seat's type. Setting Double auto-pairs the seat with an adjacent unpaired, non-aisle seat
   * in the same row (prefers the seat to the right, else the left); setting Standard on a paired seat
   * unpairs the whole group. Either clears isAisle on the clicked cell. */
  private setSeatKind(seat: CinemaServiceAgent.RoomSeatDTO, isDouble: boolean): void {
    this.pairError = false;
    if (!isDouble) {
      seat.isAisle = false;
      if (seat.seatGroupId) {
        const gid = seat.seatGroupId;
        this.seats
          .filter((s) => s.seatGroupId === gid)
          .forEach((s) => {
            s.seatGroupId = undefined;
            s.isDouble = false;
          });
      }
      this.invalidateView();
      return;
    }

    if (seat.seatGroupId) {
      return;
    }
    const rowSeats = this.seatsInRow(seat.rowName ?? '');
    const index = rowSeats.indexOf(seat);
    const right = rowSeats[index + 1];
    const left = rowSeats[index - 1];
    const partner =
      right && !right.seatGroupId && !right.isAisle
        ? right
        : left && !left.seatGroupId && !left.isAisle
          ? left
          : undefined;
    if (!partner) {
      this.pairError = true;
      return;
    }
    seat.isAisle = false;
    const gid = crypto.randomUUID();
    seat.seatGroupId = gid;
    seat.isDouble = true;
    partner.seatGroupId = gid;
    partner.isDouble = true;
    this.invalidateView();
  }

  saveSeatMap(): void {
    this.saving = true;
    const request = CinemaServiceAgent.SaveSeatMapRequest.fromJS({
      roomId: this.room.id,
      seats: this.seats.map((s) => ({
        seatId: s.id,
        seatGroupId: s.seatGroupId,
        isActive: s.isActive,
        isAisle: s.isAisle,
      })),
    });
    this._svc.saveRoomSeatMap(request).subscribe({
      next: () => {
        this.saving = false;
        this._saved = true;
        // Flush the "saving" binding synchronously before closing — MatDialog's close() triggers
        // its own change-detection pass on this still-attached view, and without this the pending
        // saving=false mutation trips NG0100 (ExpressionChangedAfterItHasBeenCheckedError).
        this._cdr.detectChanges();
        this.close();
      },
      error: () => {
        this.saving = false;
        this._cdr.markForCheck();
      },
    });
  }

  // ── Remove a single seat, shifting the rest of its row down by one ColIndex ─────

  private confirmRemoveSeat(seat: CinemaServiceAgent.RoomSeatDTO): void {
    if (this.removing || this.resizing) {
      return;
    }
    const isPaired = !!seat.seatGroupId;
    this._dialogService
      .openConfirmDialog({
        message: isPaired
          ? 'theaters.rooms.confirmRemoveDoubleSeat'
          : 'theaters.rooms.confirmRemoveSeat',
      })
      .afterClosed()
      .subscribe((confirmed) => {
        if (confirmed) {
          this.removeSeat(seat);
        }
      });
  }

  private removeSeat(seat: CinemaServiceAgent.RoomSeatDTO): void {
    this.removing = true;
    // Flush synchronously: this runs inside the confirm dialog's own afterClosed() callback, right as
    // its closing animation finishes a change-detection pass on this still-attached view. Without this,
    // the pending removing=true mutation is observed mid-digest and trips NG0100
    // (ExpressionChangedAfterItHasBeenCheckedError) on the `busy` binding — the same hazard saveSeatMap()
    // works around before closing the dialog.
    this._cdr.detectChanges();
    // Preserve unsaved pairing edits made before this removal, by seat id, so "Save" afterward still
    // persists them — the server only knows about the last-saved grouping.
    const localGroups = new Map(
      this.seats.map((s) => [
        s.id!,
        { seatGroupId: s.seatGroupId, isDouble: s.isDouble, isAisle: s.isAisle },
      ]),
    );

    this._svc
      .removeRoomSeat(
        CinemaServiceAgent.RemoveSeatRequest.fromJS({ roomId: this.room.id, seatId: seat.id }),
      )
      .subscribe({
        next: (seats) => {
          const merged = seats ?? [];
          for (const s of merged) {
            const edit = localGroups.get(s.id!);
            if (edit) {
              s.seatGroupId = edit.seatGroupId;
              s.isDouble = edit.isDouble;
              s.isAisle = edit.isAisle;
            }
          }
          // A group that lost its other half (its partner was the seat just removed) is no longer
          // a valid pair — same rule SaveSeatMapAsync applies server-side.
          const groupCounts = new Map<string, number>();
          for (const s of merged) {
            if (s.seatGroupId) {
              groupCounts.set(s.seatGroupId, (groupCounts.get(s.seatGroupId) ?? 0) + 1);
            }
          }
          for (const s of merged) {
            if (s.seatGroupId && groupCounts.get(s.seatGroupId) !== 2) {
              s.seatGroupId = undefined;
              s.isDouble = false;
            }
          }

          this.seats = merged;
          this._saved = true;
          this.removing = false;
          // Same NG0100 hazard as above: the HTTP response can land while a CDK overlay (the confirm
          // dialog's backdrop, or the snackbar on the error path) is mid-detach and already checking
          // this view, so flush synchronously rather than waiting for the next tick.
          this._cdr.detectChanges();
        },
        error: (error) => {
          this.removing = false;
          this._store.dispatch(showException({ error }));
          this._cdr.detectChanges();
        },
      });
  }

  seatsInRow(row: string): CinemaServiceAgent.RoomSeatDTO[] {
    return this.seats
      .filter((s) => s.rowName === row)
      .sort((a, b) => (a.colIndex ?? 0) - (b.colIndex ?? 0));
  }
}
