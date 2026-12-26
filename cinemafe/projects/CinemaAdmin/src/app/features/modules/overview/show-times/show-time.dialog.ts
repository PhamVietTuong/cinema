import { ChangeDetectorRef, Component, inject } from '@angular/core';
import { TranslateService, TranslatePipe } from '@ngx-translate/core';
import {
  AbstractControl,
  FormBuilder,
  FormGroup,
  ValidationErrors,
  Validators,
  ReactiveFormsModule,
} from '@angular/forms';
import {
  MatDialogRef,
  MAT_DIALOG_DATA,
  MatDialogTitle,
  MatDialogContent,
  MatDialogActions,
} from '@angular/material/dialog';
import {
  CinemaServiceAgent,
  DialogService,
  LookupCacheService,
  ProjectionFormValues,
  ShowTimeTypeValues,
  apiErrorMessage,
  toDateKey,
  toTimeKey,
} from 'CinemaLib';
import { CdkScrollable } from '@angular/cdk/scrolling';
import { MatFormField, MatError, MatHint } from '@angular/material/form-field';
import { MatSelect, MatOption } from '@angular/material/select';
import { MatInput } from '@angular/material/input';
import { MatButtonToggleGroup, MatButtonToggle } from '@angular/material/button-toggle';
import { MatSlideToggle } from '@angular/material/slide-toggle';
import { MatIcon } from '@angular/material/icon';
import { MatButton, MatIconButton } from '@angular/material/button';

type Dto = CinemaServiceAgent.ShowTimeDTO;

export interface ShowTimeDialogData {
  showTime: Dto | null;
  weekStart: Date;
  movies: CinemaServiceAgent.MovieDTO[];
  theaters: CinemaServiceAgent.TheaterDTO[];
}

/** Create/edit form for a showtime, opened via MatDialog. Resolves `true` if saved or deleted, `false` on cancel. */
@Component({
  selector: 'app-show-time-dialog',
  templateUrl: './show-time.dialog.html',
  styleUrl: './show-time.dialog.scss',
  imports: [
    MatDialogTitle,
    ReactiveFormsModule,
    CdkScrollable,
    MatDialogContent,
    MatFormField,
    MatSelect,
    MatOption,
    MatError,
    MatHint,
    MatInput,
    MatButtonToggleGroup,
    MatButtonToggle,
    MatSlideToggle,
    MatIcon,
    MatDialogActions,
    MatButton,
    MatIconButton,
    TranslatePipe,
  ],
})
export class ShowTimeDialog {
  data = inject<ShowTimeDialogData>(MAT_DIALOG_DATA);

  private readonly _lookup = inject(LookupCacheService);
  private _svc: CinemaServiceAgent.HttpService;
  private _translate: TranslateService;
  private _dialogService: DialogService;
  private _cdr: ChangeDetectorRef;
  private _dialogRef: MatDialogRef<ShowTimeDialog, boolean>;

  readonly editingId: string | null;
  readonly projectionForms = ProjectionFormValues;
  readonly showTimeTypes = ShowTimeTypeValues;
  formError: string | null = null;

  /** Once the admin has typed an end time themselves, auto-fill must stop overwriting it on
   * further movie/start changes. */
  private _endTouchedByUser = false;
  /** How many days past the start date the end time lands on, e.g. 1 for a 23:00 start that runs
   * past midnight. The form only has a single date picker (for the start), so this is tracked
   * separately and applied only when building the save payload. */
  private _endDayOffset = 0;

  /** Today as yyyy-MM-dd — the earliest date a new showtime may be scheduled on. */
  get todayYmd(): string {
    return this._ymd(new Date());
  }

  /**
   * Blocks scheduling a new showtime in the past. Editing stays unrestricted: an admin may be
   * correcting the record of a screening that already ran, which is also what the API allows
   * (ShowTimeManager only passes mustBeFuture on create).
   */
  private _notPastOnCreate = (control: AbstractControl): ValidationErrors | null => {
    if (this.editingId || !control.value) {
      return null;
    }
    return control.value < this.todayYmd ? { pastDate: true } : null;
  };

  form: FormGroup;

  constructor() {
    const svc = inject(CinemaServiceAgent.HttpService);
    const fb = inject(FormBuilder);
    const cdr = inject(ChangeDetectorRef);
    const translate = inject(TranslateService);
    const dialogService = inject(DialogService);
    const dialogRef = inject<MatDialogRef<ShowTimeDialog, boolean>>(MatDialogRef);
    const data = this.data;

    this._svc = svc;
    this._cdr = cdr;
    this._translate = translate;
    this._dialogService = dialogService;
    this._dialogRef = dialogRef;

    const st = data.showTime;
    this.editingId = st?.id ?? null;

    let dateValue = '';
    let startValue = '';
    let endValue = '';
    if (st?.startTime && st?.endTime) {
      const start = new Date(st.startTime);
      const end = new Date(st.endTime);
      dateValue = this._ymd(start);
      startValue = this._hm(start);
      endValue = this._hm(end);
      // The stored end is kept as-is until the admin changes the movie or start; from then on it
      // is auto-recomputed (start + runtime) like on create, unless they type an end themselves.
      this._endDayOffset = this._daysBetween(start, end);
    } else {
      // Anchor a new showtime on the visible week, but never before today — a new showtime
      // cannot be scheduled in the past, so pre-filling a past date from a back-navigated
      // week would open the dialog already invalid.
      const today = new Date();
      const weekEnd = this._addDays(data.weekStart, 7);
      const isThisWeek = today >= data.weekStart && today < weekEnd;
      const anchor = isThisWeek || data.weekStart < today ? today : data.weekStart;
      dateValue = this._ymd(anchor);
    }

    this.form = fb.group({
      movieId: [st?.movieId ?? '', Validators.required],
      date: [dateValue, [Validators.required, this._notPastOnCreate]],
      start: [startValue, Validators.required],
      end: [endValue, Validators.required],
      projectionForm: [
        st?.projectionForm ?? CinemaServiceAgent.ProjectionForm.TwoD,
        Validators.required,
      ],
      showTimeType: [
        st?.showTimeType ?? CinemaServiceAgent.ShowTimeType.Normal,
        Validators.required,
      ],
      theaterId: ['', Validators.required],
      roomId: [st?.roomId ?? '', Validators.required],
      basePrice: [st?.basePrice ?? 75000, [Validators.required, Validators.min(0)]],
      isActive: [st?.isActive ?? true],
    });
    this._syncRoomEnabled();
    if (st?.roomId) {
      this._loadTheaterOfRoom(st.roomId);
    }
  }

  /** Rooms of the picked theater, fetched on demand (not every room of every theater up front). */
  private _rooms: CinemaServiceAgent.RoomDTO[] = [];

  /** Editing: only the room id is known, so resolve its theater, then load that theater's rooms. */
  private _loadTheaterOfRoom(roomId: string): void {
    this._svc.getRoom(roomId).subscribe((room) => {
      const theaterId = room.theaterId ?? '';
      if (!theaterId) {
        return;
      }
      this.form.patchValue({ theaterId });
      this._syncRoomEnabled();
      this._loadRooms(theaterId);
    });
  }

  private _loadRooms(theaterId: string): void {
    this._lookup.rooms(theaterId).subscribe((r) => {
      if (this.form.value.theaterId === theaterId) {
        this._rooms = r.results ?? [];
        this._cdr.markForCheck();
      }
    });
  }

  /** Rooms of the picked theater. Empty until one is picked, so the two selects cascade. */
  get roomsForTheater(): CinemaServiceAgent.RoomDTO[] {
    const theaterId = this.form.value.theaterId;
    return theaterId ? this._rooms.filter((r) => r.theaterId === theaterId) : [];
  }

  /** A room belongs to exactly one theater, so switching theater invalidates the picked room. */
  onTheaterChange(): void {
    this._rooms = [];
    this.form.patchValue({ roomId: '' });
    this._syncRoomEnabled();
    const theaterId = this.form.value.theaterId;
    if (theaterId) {
      this._loadRooms(theaterId);
    }
  }

  /** The room select is enabled once a theater is picked (done on the control, not via [disabled] in the template). */
  private _syncRoomEnabled(): void {
    const room = this.form.controls['roomId'];
    if (this.form.value.theaterId) {
      room.enable({ emitEvent: false });
    } else {
      room.disable({ emitEvent: false });
    }
  }

  moviePoster(id?: string): string | undefined {
    return this.data.movies.find((m) => m.id === id)?.posterUrl;
  }

  /** Runtime (minutes) of the currently-picked movie, or 0 if none/unset — used for the template hint. */
  get selectedMovieDuration(): number {
    return this.data.movies.find((m) => m.id === this.form.value.movieId)?.duration ?? 0;
  }

  /** True once the end time is understood to land on the day after start — e.g. a manually-typed
   * end earlier than start (an overnight screening), or an auto-filled end that crossed midnight.
   * Shown next to the End field so the admin can see and trust it before saving. */
  get endIsNextDay(): boolean {
    return this._endDayOffset > 0;
  }

  /** Auto-fills the end time from start + the picked movie's runtime, as long as the admin hasn't
   * typed a custom end themselves; otherwise keeps a manually-typed end's day-offset in sync with
   * the current start (so moving start across midnight doesn't strand a stale offset). Wired to
   * the movie select and the start time input. */
  onMovieOrStartChange(): void {
    if (this._endTouchedByUser) {
      this._recomputeManualEndDayOffset();
      return;
    }
    const start = this.form.value.start as string;
    const duration = this.selectedMovieDuration;
    if (!start || duration <= 0) {
      return;
    }

    const endMinutesRaw = this._hmToMinutes(start) + duration;
    this._endDayOffset = Math.floor(endMinutesRaw / 1440);
    this.form.patchValue({ end: this._minutesToHm(endMinutesRaw % 1440) }, { emitEvent: false });
    this._cdr.markForCheck();
  }

  /** Marks the end time as explicitly set once the admin edits it directly, so further
   * movie/start changes stop overwriting it. */
  onEndInput(): void {
    this._endTouchedByUser = true;
    this._recomputeManualEndDayOffset();
  }

  /** A manually-typed end strictly earlier than start reads as "ends the next day" (e.g. a 23:00
   * start with a 01:56 end after adding trailer padding to an auto-filled overnight showtime) —
   * an end EQUAL to start stays same-day, so a same-time typo is still rejected by the server's
   * "must end after it starts" check rather than silently becoming a ~24-hour booking. */
  private _recomputeManualEndDayOffset(): void {
    const start = this.form.value.start as string;
    const end = this.form.value.end as string;
    this._endDayOffset = start && end && this._hmToMinutes(end) < this._hmToMinutes(start) ? 1 : 0;
    this._cdr.markForCheck();
  }

  save(): void {
    if (!this.form.valid) {
      this.form.markAllAsTouched();
      return;
    }
    const v = this.form.value;
    // `T00:00:00` forces local-midnight parsing — a bare date-only string parses as UTC midnight,
    // which _ymd (a local getFullYear/Month/Date read) would then read back as the wrong calendar
    // date west of UTC, silently collapsing the rollover back onto the start date.
    const endDate =
      this._endDayOffset > 0
        ? this._ymd(this._addDays(new Date(`${v.date}T00:00:00`), this._endDayOffset))
        : v.date;
    const payload = {
      movieId: v.movieId,
      // Append 'Z' so the picked wall-clock time is preserved end-to-end: the generated
      // DTO serialises Date via toISOString(), so without this the value is shifted by the
      // browser's UTC offset on save and again on read (e.g. 16:00 → 09:00).
      startTime: `${v.date}T${v.start}:00Z`,
      endTime: `${endDate}T${v.end}:00Z`,
      projectionForm: v.projectionForm,
      showTimeType: v.showTimeType,
      // theaterId is a UI-only cascade field; the API derives the theater from the room.
      roomId: v.roomId,
      basePrice: Number(v.basePrice),
      isActive: v.isActive,
    };
    const obs = this.editingId
      ? this._svc.updateShowTime(
          CinemaServiceAgent.UpdateShowTimeRequest.fromJS({ ...payload, id: this.editingId }),
        )
      : this._svc.createShowTime(CinemaServiceAgent.CreateShowTimeRequest.fromJS(payload));
    this.formError = null;
    obs.subscribe({
      next: () => this._dialogRef.close(true),
      error: (e) => this._showError(e, 'showTimes.saveFailed'),
    });
  }

  deleteCurrent(): void {
    if (!this.editingId) {
      return;
    }
    this._dialogService
      .openConfirmDialog({ message: 'showTimes.confirmDelete' })
      .afterClosed()
      .subscribe((confirmed) => {
        if (confirmed) {
          this._deleteConfirmed();
        }
      });
  }

  private _deleteConfirmed(): void {
    const id = this.editingId;
    if (!id) {
      return;
    }
    this.formError = null;
    this._svc.deleteShowTime(id).subscribe({
      next: () => this._dialogRef.close(true),
      error: (e) => this._showError(e, 'showTimes.deleteFailed'),
    });
  }

  cancel(): void {
    this._dialogRef.close(false);
  }

  /** Zoneless app: nothing re-renders off an rxjs error callback without markForCheck. */
  private _showError(err: unknown, fallbackKey: string): void {
    this.formError = apiErrorMessage(err, this._translate.instant(fallbackKey));
    this._cdr.markForCheck();
  }

  private _pad(n: number): string {
    return `${n}`.padStart(2, '0');
  }
  private _hm(d: Date): string {
    return toTimeKey(d);
  }
  private _ymd(d: Date): string {
    return toDateKey(d);
  }
  private _addDays(d: Date, n: number): Date {
    const r = new Date(d);
    r.setDate(r.getDate() + n);
    return r;
  }
  private _hmToMinutes(hm: string): number {
    const [h, m] = hm.split(':').map(Number);
    return h * 60 + m;
  }
  private _minutesToHm(minutes: number): string {
    return `${this._pad(Math.floor(minutes / 60))}:${this._pad(minutes % 60)}`;
  }
  /** Whole-day difference between two Dates' calendar dates (ignoring time-of-day), e.g. 1 for a
   * showtime whose end lands on the day after its start. */
  private _daysBetween(start: Date, end: Date): number {
    const startDay = new Date(start.getFullYear(), start.getMonth(), start.getDate());
    const endDay = new Date(end.getFullYear(), end.getMonth(), end.getDate());
    return Math.round((endDay.getTime() - startDay.getTime()) / 86400000);
  }
}
