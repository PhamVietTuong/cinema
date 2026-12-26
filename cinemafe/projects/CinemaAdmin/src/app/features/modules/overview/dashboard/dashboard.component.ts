import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, forkJoin, takeUntil } from 'rxjs';
import {
  CinemaServiceAgent,
  PaymentServiceAgent,
  BaseTableComponent,
  TablePage,
  TableSearchCriteria,
} from 'CinemaLib';
import { TranslateService, TranslatePipe } from '@ngx-translate/core';
import { environment } from '../../../../../environments/environment';
import { KpiCardComponent } from '../../../../../../../CinemaLib/src/lib/components/kpi-card/kpi-card.component';
import { MatFormField } from '@angular/material/form-field';
import { MatSelect, MatOption } from '@angular/material/select';
import { ReactiveFormsModule, FormsModule } from '@angular/forms';
import { EmptyStateComponent } from '../../../../../../../CinemaLib/src/lib/components/empty-state/empty-state.component';
import { MatIcon } from '@angular/material/icon';
import { RouterLink } from '@angular/router';
import {
  DatatableComponent,
  DataTableColumnDirective,
  DataTableColumnCellDirective,
  DatatableFooterDirective,
  DataTableFooterTemplateDirective,
  DatatablePagerComponent,
} from '@swimlane/ngx-datatable';
import { NgClass, DecimalPipe, DatePipe } from '@angular/common';
import { MatCard, MatCardContent } from '@angular/material/card';
import { MatPaginator } from '@angular/material/paginator';
import { VndPipe } from '../../../../../../../CinemaLib/src/lib/pipes/vnd.pipe';

/** One day of RevenueByDayDTO from GET /api/Payment/GetRevenueByDay. */
interface RevenueDay {
  date?: string;
  total?: number;
}

type Dto = PaymentServiceAgent.InvoiceDTO;

/** One plotted day: x/y in viewBox units, `label` for the axis (empty when thinned out), `title` for the hover/AT text. */
interface TrendPoint {
  x: number;
  y: number;
  label: string;
  title: string;
}

const CHART_W = 600;
const CHART_H = 220;
const PAD_X = 24;
const PAD_T = 16;
const PAD_B = 28;

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-dashboard',
  templateUrl: './dashboard.component.html',
  styleUrl: './dashboard.component.scss',
  imports: [
    KpiCardComponent,
    MatFormField,
    MatSelect,
    ReactiveFormsModule,
    FormsModule,
    MatOption,
    EmptyStateComponent,
    MatIcon,
    RouterLink,
    DatatableComponent,
    DataTableColumnDirective,
    DataTableColumnCellDirective,
    NgClass,
    DatatableFooterDirective,
    DataTableFooterTemplateDirective,
    DatatablePagerComponent,
    MatCard,
    MatCardContent,
    MatPaginator,
    DecimalPipe,
    DatePipe,
    TranslatePipe,
    VndPipe,
  ],
})
export class DashboardComponent extends BaseTableComponent<Dto> {
  private _cinema = inject(CinemaServiceAgent.HttpService);
  private _payment = inject(PaymentServiceAgent.HttpService);
  private _http = inject(HttpClient);
  private _translate = inject(TranslateService);

  override pageSize = 8;

  stats = { theaters: 0, invoicesToday: 0, revenueToday: 0, pending: 0 };
  /** % change vs yesterday; null while there is no baseline (yesterday was 0 or not loaded yet). */
  revenueDelta: number | null = null;
  invoicesDelta: number | null = null;
  topMovies: CinemaServiceAgent.MovieDTO[] = [];

  // Revenue trend as an SVG line + area in a CHART_W x CHART_H viewBox.
  revenueDays = 7;
  revenueTrend: TrendPoint[] = [];
  linePath = '';
  areaPath = '';
  readonly chartW = CHART_W;
  readonly chartH = CHART_H;
  readonly chartBase = CHART_H - PAD_B;

  protected _search(criteria: TableSearchCriteria): Observable<TablePage<Dto>> {
    return this._payment.getInvoices(
      PaymentServiceAgent.PagingSearchDTO.fromJS({
        pageIndex: criteria.pageIndex,
        pageSize: criteria.pageSize,
        filters: criteria.filters,
      }),
    );
  }

  override ngOnInit(): void {
    super.ngOnInit();

    const count = (r: { totalCount?: number }) => r.totalCount ?? 0;

    // "Orders today" needs its own date-filtered count. Reading totalCount off the list above
    // reported every invoice ever created, and summing that page's Paid rows meant "revenue today"
    // only ever counted whatever happened to fall in the first 8 rows.
    const now = new Date();
    const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const yesterday = new Date(midnight.getFullYear(), midnight.getMonth(), midnight.getDate() - 1);
    // One forkJoin: the tiles and the top-movies list land together in a single render.
    forkJoin({
      theaters: this._cinema.getTheaters(
        CinemaServiceAgent.PagingSearchDTO.fromJS({ pageIndex: 1, pageSize: 1 }),
      ),
      top: this._cinema.getNowShowingMovies(
        CinemaServiceAgent.PagingSearchDTO.fromJS({ pageIndex: 1, pageSize: 5 }),
      ),
      today: this._payment.getInvoices(
        PaymentServiceAgent.PagingSearchDTO.fromJS({
          pageIndex: 1,
          pageSize: 1,
          filters: { from: this._isoLocal(midnight), to: this._isoLocal(now) },
        }),
      ),
      // Yesterday's full day (midnight to midnight), the baseline for the 'vs yesterday' delta.
      yesterday: this._payment.getInvoices(
        PaymentServiceAgent.PagingSearchDTO.fromJS({
          pageIndex: 1,
          pageSize: 1,
          filters: { from: this._isoLocal(yesterday), to: this._isoLocal(midnight) },
        }),
      ),
      pending: this._payment.getInvoices(
        PaymentServiceAgent.PagingSearchDTO.fromJS({
          pageIndex: 1,
          pageSize: 1,
          // Filters are a string map server-side, so the enum goes over the wire as its name.
          filters: {
            status: PaymentServiceAgent.InvoiceStatus[PaymentServiceAgent.InvoiceStatus.Pending],
          },
        }),
      ),
    })
      .pipe(takeUntil(this.ngDestroyed$))
      .subscribe({
        next: (r) => {
          // Replace, never mutate: the view is OnPush.
          this.stats = {
            ...this.stats,
            theaters: count(r.theaters),
            invoicesToday: count(r.today),
            pending: count(r.pending),
          };
          this.invoicesDelta = this._pct(count(r.today), count(r.yesterday));
          this.topMovies = r.top.results ?? [];
          this._cd.markForCheck();
        },
        error: () => this._cd.markForCheck(),
      });

    this.loadRevenue();
  }

  onPeriodChange(days: number): void {
    this.revenueDays = +days;
    this.loadRevenue();
  }

  private loadRevenue(): void {
    // Direct call; typed PaymentServiceAgent.getRevenueByDay lands after NSwag regen.
    this._http
      .get<RevenueDay[]>(`${environment.apiUrl}/api/Payment/GetRevenueByDay`, {
        params: { days: this.revenueDays },
      })
      .pipe(takeUntil(this.ngDestroyed$))
      .subscribe({
        next: (days) => {
          const series = days ?? [];
          this._buildChart(series);
          // The series always ends on today, so today's revenue comes from the server's own
          // Paid-invoice totals rather than being re-derived from a page of the invoice list.
          const today = series.length ? (series[series.length - 1].total ?? 0) : 0;
          const prev = series.length > 1 ? (series[series.length - 2].total ?? 0) : 0;
          this.stats = { ...this.stats, revenueToday: today };
          this.revenueDelta = this._pct(today, prev);
          this._cd.markForCheck();
        },
        error: () => {
          this.revenueTrend = [];
          this.linePath = '';
          this.areaPath = '';
          this._cd.markForCheck();
        },
      });
  }

  /** Local wall-clock ISO with no timezone suffix — the server's date filters compare against
   *  values written the same way, so sending a UTC instant here would shift the day boundary. */
  private _isoLocal(d: Date): string {
    const p = (n: number) => `${n}`.padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  }

  /** Percent change from `prev` to `cur`; null when there is nothing to compare against. */
  private _pct(cur: number, prev: number): number | null {
    return prev > 0 ? ((cur - prev) / prev) * 100 : null;
  }

  private _buildChart(days: RevenueDay[]): void {
    if (!days.length) {
      this.revenueTrend = [];
      this.linePath = '';
      this.areaPath = '';
      return;
    }
    const weekdays = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
    const max = Math.max(1, ...days.map((d) => d.total ?? 0));
    const innerW = CHART_W - PAD_X * 2;
    const innerH = CHART_H - PAD_T - PAD_B;
    // On the 30-day view label roughly every 5th day (always the last) so the axis stays readable at 360px.
    const step = this.revenueDays > 7 ? 5 : 1;
    this.revenueTrend = days.map((d, i) => {
      const dt = d.date ? new Date(d.date) : null;
      const total = d.total ?? 0;
      const showLabel = (days.length - 1 - i) % step === 0;
      return {
        x: PAD_X + (days.length === 1 ? innerW / 2 : (innerW * i) / (days.length - 1)),
        y: PAD_T + innerH * (1 - total / max),
        label:
          dt && showLabel ? (this.revenueDays > 7 ? `${dt.getDate()}` : weekdays[dt.getDay()]) : '',
        title: `${dt ? dt.toLocaleDateString('vi-VN') : ''}: ${total.toLocaleString('vi-VN')}đ`,
      };
    });
    const pts = this.revenueTrend.map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`);
    this.linePath = `M${pts.join(' L')}`;
    const last = this.revenueTrend[this.revenueTrend.length - 1];
    const first = this.revenueTrend[0];
    this.areaPath = `${this.linePath} L${last.x.toFixed(1)} ${this.chartBase} L${first.x.toFixed(1)} ${this.chartBase} Z`;
  }

  statusLabel(s?: PaymentServiceAgent.InvoiceStatus): string {
    switch (s) {
      case PaymentServiceAgent.InvoiceStatus.Paid:
        return this._translate.instant('dashboard.statusPaid');
      case PaymentServiceAgent.InvoiceStatus.Pending:
        return this._translate.instant('dashboard.statusPending');
      case PaymentServiceAgent.InvoiceStatus.Cancelled:
        return this._translate.instant('dashboard.statusCancelled');
      case PaymentServiceAgent.InvoiceStatus.Failed:
        return this._translate.instant('dashboard.statusFailed');
      default:
        return '—';
    }
  }

  statusClass(s?: PaymentServiceAgent.InvoiceStatus): string {
    switch (s) {
      case PaymentServiceAgent.InvoiceStatus.Paid:
        return 'ad-pill--success';
      case PaymentServiceAgent.InvoiceStatus.Pending:
        return 'ad-pill--warn';
      case PaymentServiceAgent.InvoiceStatus.Cancelled:
      case PaymentServiceAgent.InvoiceStatus.Failed:
        return 'ad-pill--danger';
      default:
        return 'ad-pill--neutral';
    }
  }
}
