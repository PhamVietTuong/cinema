import { Component, Input, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { MatDialog } from '@angular/material/dialog';
import {
  CinemaServiceAgent,
  BaseTableComponent,
  TablePage,
  TableSearchCriteria,
  DialogService,
  RoomStatusValues,
  LookupCacheService,
} from 'CinemaLib';
import { RoomDialog } from './room.dialog';
import { SeatMapDialog } from './seat-map.dialog';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { MatCard, MatCardContent } from '@angular/material/card';
import { ReactiveFormsModule } from '@angular/forms';
import { MatFormField, MatLabel } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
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
import { TranslatePipe } from '@ngx-translate/core';

type Dto = CinemaServiceAgent.RoomDTO;

/** Room management scoped to a single theater: list, create/update, and seat-map editor. */
@Component({
  selector: 'app-theater-rooms',
  templateUrl: './theater-rooms.component.html',
  styleUrl: './theater-rooms.component.scss',
  imports: [
    MatButton,
    MatIcon,
    MatCard,
    MatCardContent,
    ReactiveFormsModule,
    MatFormField,
    MatLabel,
    MatInput,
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
    TranslatePipe,
  ],
})
export class TheaterRoomsComponent extends BaseTableComponent<Dto> {
  private _svc = inject(CinemaServiceAgent.HttpService);
  private _dialog = inject(MatDialog);
  private _dialogService = inject(DialogService);

  private readonly _lookup = inject(LookupCacheService);
  /** The theater whose rooms this list manages. */
  @Input({ required: true }) theaterId!: string;

  readonly statuses = RoomStatusValues;
  roomTypes: CinemaServiceAgent.RoomTypeDTO[] = [];

  override ngOnInit(): void {
    super.ngOnInit();
    this._svc
      .getRoomTypes(
        CinemaServiceAgent.PagingSearchDTO.fromJS({
          pageIndex: 1,
          pageSize: 200,
          filters: { theaterId: this.theaterId },
        }),
      )
      .subscribe((r) => {
        this.roomTypes = r.results ?? [];
        this._cd.markForCheck();
      });
  }

  protected override _createSearchForm(): void {
    this.searchForm = this._formBuilder.group({ name: [''] });
  }

  protected _search(criteria: TableSearchCriteria): Observable<TablePage<Dto>> {
    return this._svc.getRooms(
      CinemaServiceAgent.PagingSearchDTO.fromJS({
        pageIndex: criteria.pageIndex,
        pageSize: criteria.pageSize,
        filters: criteria.filters,
      }),
    );
  }

  protected override _extraFilters(): Record<string, unknown> {
    return { theaterId: this.theaterId };
  }

  protected override _searchStateKey(): string {
    return this._router.url + '#rooms';
  }

  openCreate(): void {
    this._dialog
      .open(RoomDialog, {
        width: '600px',
        maxWidth: '100vw',
        data: { theaterId: this.theaterId, room: null, roomTypes: this.roomTypes },
      })
      .afterClosed()
      .subscribe((saved) => {
        if (saved) {
          this._lookup.invalidate('rooms');
          this.triggerSearch();
        }
      });
  }

  edit(item: Dto): void {
    this._dialog
      .open(RoomDialog, {
        width: '600px',
        maxWidth: '100vw',
        data: { theaterId: this.theaterId, room: item, roomTypes: this.roomTypes },
      })
      .afterClosed()
      .subscribe((saved) => {
        if (saved) {
          this._lookup.invalidate('rooms');
          this.triggerSearch();
        }
      });
  }

  openSeatMap(room: Dto): void {
    this._dialog
      .open(SeatMapDialog, {
        width: '90vw',
        maxWidth: '1100px',
        data: { theaterId: this.theaterId, room },
      })
      .afterClosed()
      .subscribe((saved) => {
        if (saved) {
          this._lookup.invalidate('rooms');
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
    this._svc.deleteRoom(id).subscribe(() => {
      this._lookup.invalidate('rooms');
      this.triggerSearch();
    });
  }

  roomTypeName(id?: string): string {
    return this.roomTypes.find((t) => t.id === id)?.name ?? '—';
  }

  statusLabel(s?: CinemaServiceAgent.RoomStatus): string {
    return this.statuses.find((x) => x.value === s)?.name ?? '—';
  }
}
