import { ChangeDetectorRef, Component, DestroyRef, OnInit, effect, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, FormGroup } from '@angular/forms';
import { Router } from '@angular/router';
import { MatDialog } from '@angular/material/dialog';
import { Store } from '@ngrx/store';
import { Subject } from 'rxjs';
import { debounceTime, distinctUntilChanged, filter, pairwise } from 'rxjs/operators';
import {
  EmptyStateComponent,
  FilterBarComponent,
  FilterBarField,
  IncidentCategoryValues,
  IncidentStatusValues,
  SharedModule,
  CinemaServiceAgent,
  StaffHubService,
  StatusPillComponent,
  incidentCategoryLabel,
  hideLoading,
  showException,
  showLoading,
} from 'CinemaLib';
import { TheaterContextService } from '../../core/theater-context.service';
import { ReportIncidentDialog } from './report-incident.dialog';

/** Paged incident list of the current theater with status / category / date filters and a "report" action. */
@Component({
  selector: 'staff-incident-list',
  standalone: true,
  imports: [SharedModule, StatusPillComponent, EmptyStateComponent, FilterBarComponent],
  templateUrl: './incident-list.component.html',
  styleUrl: './incident-list.component.scss',
})
export class IncidentListComponent implements OnInit {
  readonly pageSize = 10;
  readonly categoryLabel = incidentCategoryLabel;

  readonly filterFields: FilterBarField[] = [
    {
      key: 'status',
      type: 'select',
      labelKey: 'common.status',
      options: IncidentStatusValues.map((s) => ({ value: String(s.value), labelKey: s.name })),
    },
    {
      key: 'category',
      type: 'select',
      labelKey: 'incidents.fields.category',
      options: IncidentCategoryValues.map((c) => ({ value: String(c.value), labelKey: c.name })),
    },
    { key: 'from', type: 'date', labelKey: 'opsCommon.from' },
    { key: 'to', type: 'date', labelKey: 'opsCommon.to' },
  ];

  searchForm: FormGroup;
  rows: CinemaServiceAgent.IncidentDTO[] = [];
  total = 0;
  pageIndex = 0;
  loading = false;

  private readonly _ops = inject(CinemaServiceAgent.HttpService);
  private readonly _theaterContext = inject(TheaterContextService);
  private readonly _hub = inject(StaffHubService);
  private readonly _store = inject(Store);
  private readonly _router = inject(Router);
  private readonly _dialog = inject(MatDialog);
  private readonly _cd = inject(ChangeDetectorRef);
  private readonly _filterChange$ = new Subject<void>();
  private readonly _destroyRef = inject(DestroyRef);

  constructor() {
    const fb = inject(FormBuilder);

    this.searchForm = fb.group({ status: [''], category: [''], from: [''], to: [''] });
    effect(() => {
      const theaterId = this._theaterContext.currentTheaterId();
      this.pageIndex = 0;
      this.load();
      // An Admin has no theater claim: tell the hub which theater's incidents to push (pinned staff join their own on connect).
      if (this._theaterContext.isAdmin()) {
        this._hub.setTheater(theaterId).catch(() => undefined);
      }
    });
  }

  get theaterId(): string {
    return this._theaterContext.currentTheaterId() ?? '';
  }

  ngOnInit(): void {
    // Live updates: the list refreshes itself when an incident is raised for this theater (IncidentRaised) and after a
    // reconnect (events may have been missed). It still works without the hub: a failed connect only means no push.
    this._hub.start().catch(() => undefined);
    this._hub.incidentRaised$.pipe(takeUntilDestroyed(this._destroyRef)).subscribe((incident) => {
      if (!incident.theaterId || incident.theaterId === this.theaterId) {
        this.load();
      }
    });
    this._hub.reconnected$.pipe(takeUntilDestroyed(this._destroyRef)).subscribe(() => this.load());
    // The list loads as soon as the screen opens but the hub connects a moment later: an incident raised in that gap would
    // be missed forever. When the connection comes up (false -> true) refetch once; if it was already up, nothing is missed.
    this._hub.connected$
      .pipe(
        distinctUntilChanged(),
        pairwise(),
        filter(([wasUp, isUp]) => !wasUp && isUp),
        takeUntilDestroyed(this._destroyRef),
      )
      .subscribe(() => this.load());
    this._filterChange$
      .pipe(debounceTime(300), takeUntilDestroyed(this._destroyRef))
      .subscribe(() => {
        this.pageIndex = 0;
        this.load();
      });
  }

  onFilterChange(): void {
    this._filterChange$.next();
  }

  onPage(pageIndex: number): void {
    this.pageIndex = pageIndex;
    this.load();
  }

  load(): void {
    const theaterId = this.theaterId;
    if (!theaterId) {
      this.rows = [];
      this.total = 0;
      this._cd.markForCheck();
      return;
    }
    const filters: { [key: string]: string } = { theaterId };
    const raw = this.searchForm.value as Record<string, string>;
    for (const key of Object.keys(raw)) {
      const value = (raw[key] ?? '').toString().trim();
      if (value) {
        filters[key] = value;
      }
    }
    this.loading = true;
    this._store.dispatch(showLoading());
    this._ops
      .getIncidents(
        CinemaServiceAgent.PagingSearchDTO.fromJS({
          pageIndex: this.pageIndex + 1,
          pageSize: this.pageSize,
          filters,
        }),
      )
      .pipe(takeUntilDestroyed(this._destroyRef))
      .subscribe({
        next: (result) => {
          this.rows = result.results ?? [];
          this.total = result.totalCount ?? 0;
          this._cd.markForCheck();
        },
        error: (error) => this._store.dispatch(showException({ error })),
      })
      .add(() => {
        this.loading = false;
        this._store.dispatch(hideLoading());
        this._cd.markForCheck();
      });
  }

  report(): void {
    this._dialog
      .open(ReportIncidentDialog, {
        width: '560px',
        maxWidth: '95vw',
        data: { theaterId: this.theaterId },
      })
      .afterClosed()
      .subscribe((incident) => {
        if (incident?.id) {
          this._router.navigate(['/incidents', incident.id]);
        }
      });
  }

  open(row: CinemaServiceAgent.IncidentDTO): void {
    this._router.navigate(['/incidents', row.id]);
  }
}
