import { ChangeDetectorRef, Component, OnDestroy, OnInit, inject } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import {
  SharedModule,
  QrCodeComponent,
  PaymentServiceAgent,
  IdentityServiceAgent,
  CinemaServiceAgent,
  BookingHubService,
  seatKindLabel,
  screeningFormatLabel,
  joinSeatLabels,
  translateApiError,
  formatVnd,
} from 'CinemaLib';
import { MatDialog } from '@angular/material/dialog';
import { Observable, Subscription, catchError, map, of } from 'rxjs';
import { TranslateService } from '@ngx-translate/core';
import {
  DiscountCodeDialog,
  DiscountCheckResult,
  DiscountCodeDialogResult,
} from './discount-code.dialog';
import { PointsRedeemDialog } from './points-redeem.dialog';
import {
  BookingCheckoutSeat,
  BookingCheckoutFood,
  BookingCheckoutState,
  takePendingCheckout,
} from './booking-checkout.state';
import { movieDetailUrl } from '../../../../shared/movie-route';

/**
 * Second page of the booking flow: payment. Reached via BookingSelectionComponent's
 * `proceedToCheckout()` — either the standalone `/booking/seats` page or the panel embedded on the
 * movie-detail page — which hands over the chosen seats/food (and, when embedded, the detail page's
 * URL as `backUrl`) as router navigation state; this page never re-fetches seats/categories, it just
 * prices and pays what arrived in that state.
 */
@Component({
  selector: 'app-booking-checkout',
  standalone: true,
  imports: [SharedModule, QrCodeComponent],
  templateUrl: './booking-checkout.component.html',
  styleUrl: './booking-checkout.component.scss',
})
export class BookingCheckoutComponent implements OnInit, OnDestroy {
  private _route = inject(ActivatedRoute);
  private _router = inject(Router);
  private _paymentService = inject(PaymentServiceAgent.HttpService);
  private _identityService = inject(IdentityServiceAgent.HttpService);
  private _hub = inject(BookingHubService);
  private _cdr = inject(ChangeDetectorRef);
  private _translate = inject(TranslateService);
  private _cinemaService = inject(CinemaServiceAgent.HttpService);
  private _dialog = inject(MatDialog);

  seatKindLabel(seat: { seatKind: string }): string {
    return seatKindLabel(seat.seatKind === 'Double');
  }

  seats: BookingCheckoutSeat[] = [];
  foods: BookingCheckoutFood[] = [];
  showTimeId = '';
  roomId = '';
  /** Where "Quay lại chọn ghế" returns to — the movie-detail page when the booking panel was
   * embedded there, or unset to fall back to the standalone `/booking/seats` page. */
  private _backUrl = '';
  /** The movie's slug, captured once `_loadOrderContext` resolves it — used to route back to its
   * detail page once the hold expires, when `_backUrl` wasn't supplied (standalone `/booking/seats`
   * entry). */
  private _movieSlug = '';
  private _holdExpiredRedirectTimer: ReturnType<typeof setTimeout> | null = null;

  // Mirrors PendingBookingReaper's hold window server-side.
  private static readonly HOLD_SECONDS = 15 * 60;

  /** Client-side seat-hold countdown, started on arrival here — this mirrors
   * PendingBookingReaper's 15-minute hold window, which only begins once the booking exists as a
   * Pending invoice (i.e. from this page onward). The SignalR seat lock, started on page 1 and
   * carried over by NOT stopping the hub connection during navigation, is what protects the seats
   * up to this point. */
  holdSecondsLeft = BookingCheckoutComponent.HOLD_SECONDS;
  holdExpired = false;
  private _holdTimer: ReturnType<typeof setInterval> | null = null;

  paymentMethod = 'VNPay';
  loading = false;
  error = '';
  /** The last createBooking failure was a stock problem — show the localized hint to go back and adjust. */
  stockProblem = false;
  bookingSuccess = false;
  bookingCode = '';
  /** Per-ticket QR tokens shown after payment; the gate validates these, not the invoice code. */
  ticketQrs: { seatLabel: string; qrCode: string }[] = [];

  /** Payment options in display order; `svg` picks a custom svg-icon, otherwise `icon` is a Material icon. */
  readonly methods: {
    value: string;
    labelKey: string;
    app: string;
    svg?: string;
    icon?: string;
  }[] = [{ value: 'VNPay', labelKey: 'booking.confirm.vnpay', app: 'VNPAY', svg: 'vnpay' }];

  /** Display name of the selected gateway for the instruction note; never falls back to another gateway's name. */
  get paymentAppName(): string {
    return this.methods.find((m) => m.value === this.paymentMethod)?.app ?? this.paymentMethod;
  }

  // Order context for the summary card, loaded after arrival; blank until each lookup answers.
  movieTitle = '';
  ageCode = '';
  /** Minimum viewer age of the film (0 when unrated); from 13 up the customer must confirm the age rating. */
  ageMinAge = 0;
  ageConfirmed = false;
  /** True when the movie lookup failed: the rating is unknown, so the checkbox is shown with generic wording. */
  ageRatingUnknown = false;
  moviePosterUrl = '';
  movieDuration = 0;
  movieGenres = '';
  movieLanguage = '';
  /** e.g. "IMAX 3D": the room type plus the projection dimension of this showtime. */
  screeningFormat = '';
  theaterName = '';
  theaterAddress = '';
  roomName = '';
  startTime: Date | null = null;

  discountCode = '';
  discountValid: boolean | null = null;
  discountMessage = '';
  discountAmount = 0;

  theaterId = '';
  /** VND value of 1 loyalty point — fetched from the server for this booking's theater; 0 until loaded. */
  pointValue = 0;
  /** VND that must be spent to earn 1 point — fetched alongside pointValue; 0 until loaded. */
  pointsPerUnit = 0;
  pointsBalance = 0;
  pointsToRedeem = 0;
  pointsRedeemed = 0;

  get totalPrice(): number {
    return this.seats.reduce((sum, s) => sum + s.price, 0);
  }

  /** One display line per ticket: a Double pair's two halved prices are summed back into the
   * single whole-seat price the customer was quoted, instead of showing two confusing half lines. */
  get ticketLines(): { label: string; seatKind: string; categoryName: string; price: number }[] {
    const groups = new Map<string, BookingCheckoutSeat[]>();
    for (const s of this.seats) {
      const key = s.seatGroupId ?? s.seatId;
      const group = groups.get(key);
      if (group) {
        group.push(s);
      } else {
        groups.set(key, [s]);
      }
    }
    return [...groups.values()].map((group) => ({
      label: joinSeatLabels(
        group.map((s) => s.label),
        '-',
      ),
      seatKind: group[0].seatKind,
      categoryName: group[0].patronCategoryName,
      price: group.reduce((sum, s) => sum + s.price, 0),
    }));
  }

  get foodTotal(): number {
    return this.foods.reduce((sum, f) => sum + f.unitPrice * f.quantity, 0);
  }

  get grandTotal(): number {
    return this.totalPrice + this.foodTotal;
  }

  /** Point count used to phrase the redeem rate in the summary ("100 points = 1.000đ"). */
  readonly ratePoints = 100;

  /** Order total after the applied promotion code, never below 0. The server applies the promotion
   * first and redeems points only against what remains, so every amount below builds on this one. */
  get afterPromotion(): number {
    // The server's own quote wins: it also knows the auto-apply promotion program, which no screen value carries.
    if (this.quote) {
      return Math.round((this.quote.finalAmount ?? 0) + (this.quote.pointsValue ?? 0));
    }
    // Whole VND, like the server, which rounds before redeeming points.
    return Math.round(
      Math.max(0, this.grandTotal - (this.discountValid ? this.discountAmount : 0)),
    );
  }

  get maxRedeemablePoints(): number {
    if (this.pointValue <= 0) {
      return 0;
    }
    return Math.min(this.pointsBalance, Math.floor(this.afterPromotion / this.pointValue));
  }

  get pointsDiscount(): number {
    if (this.quote) {
      return this.quote.pointsValue ?? 0;
    }
    return (this.pointsToRedeem || 0) * this.pointValue;
  }

  /** Amount to pay: promotion first, then points up to the remainder. The single source for the summary,
   * the success ticket and the points-to-earn estimate. */
  get finalTotal(): number {
    if (this.quote) {
      return Math.max(0, this.quote.finalAmount ?? 0);
    }
    return Math.max(0, this.afterPromotion - this.pointsDiscount);
  }

  /**
   * The price the server would charge for this order right now (QuoteBooking: the very composition CreateBooking commits),
   * so the summary shows what VNPay is asked for, including an auto-apply promotion program. Null until the first answer or
   * when the quote fails; the screen then falls back to its own arithmetic and CreateBooking stays the authority.
   */
  quote: PaymentServiceAgent.BookingQuoteDTO | null = null;
  private _quoteSub: Subscription | null = null;

  /** The order as CreateBooking and QuoteBooking both take it. */
  private _bookingRequest(): PaymentServiceAgent.CreateBookingRequest {
    return PaymentServiceAgent.CreateBookingRequest.fromJS({
      showTimeId: this.showTimeId,
      roomId: this.roomId,
      // Price is derived server-side from each seat's type multiplier and its own patron category.
      seats: this.seats.map((s) =>
        PaymentServiceAgent.BookingSeatItem.fromJS({
          seatId: s.seatId,
          patronCategoryId: s.patronCategoryId || undefined,
        }),
      ),
      foods: this.foods.map((f) =>
        PaymentServiceAgent.BookingFoodItem.fromJS({
          foodAndDrinkId: f.foodAndDrinkId,
          quantity: f.quantity,
        }),
      ),
      discountCode: this.discountCode.trim() || undefined,
      paymentMethod: this.paymentMethod,
      pointsToRedeem: this.pointsToRedeem || undefined,
      // Pass our live hub connection id (carried over from page 1) so the server ignores our own
      // held seats when enforcing locks.
      connectionId: this._hub.connectionId ?? undefined,
      ageConfirmed: this.ageConfirmed,
    });
  }

  /** Asks the server for the current price; the latest answer wins, an older one still in flight is dropped. */
  refreshQuote(): void {
    if (!this.seats.length && !this.foods.length) {
      return;
    }
    this._quoteSub?.unsubscribe();
    // A quote never records the age confirmation (that is CreateBooking's job), so it must not fail on it.
    const request = this._bookingRequest();
    request.ageConfirmed = true;
    this._quoteSub = this._paymentService.quoteBooking(request).subscribe({
      next: (quote) => {
        this.quote = quote ?? null;
        this._cdr.markForCheck();
      },
      error: () => {
        this.quote = null;
        this._cdr.markForCheck();
      },
    });
  }

  /** Estimated points earned on payment: floor(amount to pay / PointsPerUnit). Only an estimate — the
   * server's actual credited amount can differ. Displayed with "up to" wording for that reason. */
  get pointsToEarn(): number {
    if (this.pointsPerUnit <= 0) {
      return 0;
    }
    return Math.floor(this.finalTotal / this.pointsPerUnit);
  }

  ngOnInit(): void {
    let state = history.state as Partial<BookingCheckoutState> | undefined;
    if (!state?.seats?.length) {
      // Resuming after a login redirect: the order was parked in sessionStorage.
      state = takePendingCheckout();
    }
    if (!state?.seats?.length) {
      // Reload/deep-link with no order in flight — never render an empty checkout.
      const showTimeId = this._route.snapshot.queryParams['showTimeId'];
      const roomId = this._route.snapshot.queryParams['roomId'];
      if (showTimeId && roomId) {
        this._router.navigate(['/booking/seats'], { queryParams: { showTimeId, roomId } });
      } else {
        this._router.navigate(['/']);
      }
      return;
    }

    this.showTimeId = state.showTimeId ?? '';
    this.roomId = state.roomId ?? '';
    this.seats = state.seats;
    this.foods = state.foods ?? [];
    this._backUrl = state.backUrl ?? '';

    this._startHoldCountdown();
    // The selection lock lasts 5 minutes but this page promises 15: stretch the server-side lock to match.
    this._hub
      .extendHold(
        this.showTimeId,
        this.roomId,
        this.seats.map((s) => s.seatId),
      )
      .catch(() => {
        /* best effort: the seat lock is advisory, the booking itself still validates the seats */
      });
    this._loadOrderContext();
    this.refreshQuote();

    this._identityService.getProfile().subscribe({
      next: (u) => {
        this.pointsBalance = u.points ?? 0;
        this._cdr.markForCheck();
      },
      error: () => this._cdr.markForCheck(),
    });
  }

  /** Asks the server whether a promo code can be used for this order; failures come back as an invalid result. */
  checkDiscountCode(code: string): Observable<DiscountCheckResult> {
    return this._paymentService
      .validateDiscountCode(
        PaymentServiceAgent.ValidateDiscountCodeRequest.fromJS({
          code,
          roomId: this.roomId,
          showTimeId: this.showTimeId,
          total: this.grandTotal,
          // The promo's saving is computed per-ticket-unit server-side, same basis as booking — send the
          // seats already chosen on this page (a food-only order sends none; the code is still validated).
          seats: this.seats.map((s) =>
            PaymentServiceAgent.BookingSeatItem.fromJS({
              seatId: s.seatId,
              patronCategoryId: s.patronCategoryId || undefined,
            }),
          ),
        }),
      )
      .pipe(
        map((res) => {
          const amount = res?.discountAmount ?? 0;
          return {
            valid: !!res?.valid,
            discountAmount: amount,
            message: res?.valid
              ? this._translate.instant('booking.summary.discountSaves', {
                  code,
                  amount: formatVnd(amount),
                })
              : res?.message
                ? translateApiError(res.message)
                : this._translate.instant('booking.summary.discountInvalid'),
          };
        }),
        catchError((err) =>
          of({
            valid: false,
            discountAmount: 0,
            message: this._err(err, this._translate.instant('booking.summary.discountInvalid')),
          }),
        ),
      );
  }

  openDiscountDialog(): void {
    this._dialog
      .open(DiscountCodeDialog, {
        data: { code: this.discountCode, check: (code: string) => this.checkDiscountCode(code) },
        width: '420px',
        maxWidth: '92vw',
      })
      .afterClosed()
      .subscribe((result: DiscountCodeDialogResult | undefined) => {
        if (result) {
          this.discountCode = result.code;
          this.discountValid = result.valid;
          this.discountMessage = result.message;
          this.discountAmount = result.discountAmount;
          // A new or removed code changes the remainder points can cover — re-clamp what was entered.
          this.clampPoints();
          this.refreshQuote();
          this._cdr.markForCheck();
        }
      });
  }

  openPointsDialog(): void {
    this._dialog
      .open(PointsRedeemDialog, {
        data: {
          balance: this.pointsBalance,
          max: this.maxRedeemablePoints,
          value: this.pointsToRedeem,
          pointValue: this.pointValue,
        },
        width: '420px',
        maxWidth: '92vw',
      })
      .afterClosed()
      .subscribe((points: number | undefined) => {
        if (points !== undefined) {
          this.pointsToRedeem = points;
          this.clampPoints();
          this.refreshQuote();
          this._cdr.markForCheck();
        }
      });
  }

  /** The redeem value is disabled (max 0) until this resolves; a failed lookup never blocks payment. */
  private _loadLoyaltyRate(): void {
    this._cinemaService.getEffectiveLoyaltyRate(this.theaterId).subscribe({
      next: (rate) => {
        this.pointValue = rate?.pointValueVnd ?? 0;
        this.pointsPerUnit = rate?.pointsPerUnit ?? 0;
        this._cdr.markForCheck();
      },
      error: () => {
        this._cdr.markForCheck();
      },
    });
  }

  /** Best-effort display data only: a failed lookup leaves its fields blank and never blocks payment. */
  private _loadOrderContext(): void {
    this._cinemaService.getShowTime(this.showTimeId).subscribe({
      next: (st) => {
        this.startTime = st.startTime ?? null;
        this.roomName = st.roomName ?? '';
        this.screeningFormat = screeningFormatLabel(st.roomTypeName, st.projectionForm);
        this._cdr.markForCheck();
        if (st.movieId) {
          this._cinemaService.getMovie(st.movieId).subscribe({
            next: (m) => {
              this.movieTitle = m.title ?? '';
              this.ageCode = m.ageRestrictionCode ?? '';
              this.ageMinAge = m.ageRestrictionMinAge ?? 0;
              this.moviePosterUrl = m.posterUrl ?? '';
              this.movieDuration = m.duration ?? 0;
              this.movieGenres = (m.genres ?? []).join(', ');
              this.movieLanguage = [m.language, m.subtitle].filter((x) => !!x).join(' · ');
              this._movieSlug = m.slug ?? '';
              this._cdr.markForCheck();
            },
            error: () => {
              /* summary stays without a title */
              this.ageRatingUnknown = true;
              this._cdr.markForCheck();
            },
          });
        }
      },
      error: () => {
        /* summary stays without showtime details */
        this.ageRatingUnknown = true;
        this._cdr.markForCheck();
      },
    });
    this._cinemaService.getRoom(this.roomId).subscribe({
      next: (room) => {
        this.roomName = this.roomName || (room.name ?? '');
        this._cdr.markForCheck();
        if (room.theaterId) {
          this.theaterId = room.theaterId;
          this._loadLoyaltyRate();
          this._cinemaService.getTheater(room.theaterId).subscribe({
            next: (t) => {
              this.theaterName = t.name ?? '';
              this.theaterAddress = t.address ?? '';
              this._cdr.markForCheck();
            },
            error: () => {
              /* summary stays without the cinema */
            },
          });
        }
      },
      error: () => {
        /* summary stays without the room */
      },
    });
  }

  /** Distinct ticket categories in the order, e.g. "Adult, Student". */
  get ticketTypes(): string {
    return [...new Set(this.ticketLines.map((t) => t.categoryName))].join(', ');
  }

  get seatCodes(): string {
    return this.ticketLines.map((t) => t.label).join(', ');
  }

  get foodSummary(): string {
    return this.foods.map((f) => `${f.quantity} × ${f.name}`).join(' · ');
  }

  ngOnDestroy(): void {
    this._quoteSub?.unsubscribe();
    if (this._holdTimer) {
      clearInterval(this._holdTimer);
    }
    if (this._holdExpiredRedirectTimer) {
      clearTimeout(this._holdExpiredRedirectTimer);
    }
    // Always release the hub connection (and the seat locks it holds) on the way out — including
    // "Back to seats", since BookingHubService.startConnection always opens a NEW connection rather
    // than reusing one, so a kept-alive connection here would never be released (its locks would
    // never expire in GetSeatsAsync either) and page 1 re-locks fine on a fresh connection anyway.
    this._hub.stopConnection();
  }

  backToSeats(): void {
    // Hands the order back so the seat-selection UI (standalone page or movie-detail panel) can
    // re-select and re-lock the same seats/tickets/food instead of starting the customer over.
    const restore: BookingCheckoutState = {
      showTimeId: this.showTimeId,
      roomId: this.roomId,
      seats: this.seats,
      foods: this.foods,
    };
    if (this._backUrl) {
      this._router.navigateByUrl(this._backUrl, { state: { restore } });
      return;
    }
    this._router.navigate(['/booking/seats'], {
      queryParams: { showTimeId: this.showTimeId, roomId: this.roomId },
      state: { restore },
    });
  }

  private _startHoldCountdown(): void {
    this._holdTimer = setInterval(() => {
      if (this.holdSecondsLeft > 0) {
        this.holdSecondsLeft--;
      }
      if (this.holdSecondsLeft === 0) {
        this.holdExpired = true;
        if (this._holdTimer) {
          clearInterval(this._holdTimer);
        }
        this._redirectAfterHoldExpired();
      }
      this._cdr.markForCheck();
    }, 1000);
  }

  /** Once the hold lapses there's nothing left to pay for — the seats are no longer guaranteed —
   * so after a few seconds to let the "hold expired" note register, send the customer back to the
   * movie's detail page to restart the flow. Skipped if a payment is already in flight or already
   * succeeded, so this never yanks the user away mid-payment or off the success screen. */
  private _redirectAfterHoldExpired(): void {
    this._holdExpiredRedirectTimer = setTimeout(() => {
      if (this.loading || this.bookingSuccess) {
        return;
      }
      const url = this._backUrl || (this._movieSlug ? movieDetailUrl(this._movieSlug) : '/');
      this._router.navigateByUrl(url);
    }, 4000);
  }

  get holdCountdown(): string {
    const m = Math.floor(this.holdSecondsLeft / 60);
    const s = this.holdSecondsLeft % 60;
    return `${m}:${s.toString().padStart(2, '0')}`;
  }

  clampPoints(): void {
    const n = Math.floor(this.pointsToRedeem || 0);
    this.pointsToRedeem = Math.max(0, Math.min(n, this.maxRedeemablePoints));
  }

  /** Mirrors the server rule (BookingManager): films rated 13+ need the customer's age confirmation. */
  get needsAgeConfirmation(): boolean {
    return this.ageRatingUnknown || this.ageMinAge >= BookingCheckoutComponent.AGE_CONFIRM_MIN_AGE;
  }

  static readonly AGE_CONFIRM_MIN_AGE = 13;

  confirmBooking(): void {
    if (this.needsAgeConfirmation && !this.ageConfirmed) {
      this.error =
        this.ageRatingUnknown && this.ageMinAge === 0
          ? this._translate.instant('booking.errors.ageNotConfirmedGeneric')
          : this._translate.instant('booking.errors.ageNotConfirmed', { age: this.ageMinAge });
      this._cdr.markForCheck();
      return;
    }
    this.clampPoints();
    this.loading = true;
    this.error = '';
    this.stockProblem = false;
    const request = this._bookingRequest();
    this._paymentService.createBooking(request).subscribe({
      next: (res) => {
        this.pointsRedeemed = res?.pointsRedeemed ?? 0;
        const invoiceId = res?.invoiceId;
        const code = res?.invoiceCode ?? res?.invoiceId ?? '';
        if (!invoiceId) {
          this._showSuccess(code);
          return;
        }
        this._initiatePayment(invoiceId, code);
      },
      error: (err) => {
        this.error = this._err(err, this._translate.instant('booking.errors.bookingFailed'));
        this.stockProblem = BookingCheckoutComponent.isStockError(this.error);
        this.loading = false;
        this._cdr.markForCheck();
      },
    });
  }

  /** True when a server error message reports an out-of-stock / insufficient-quantity food or combo. */
  static isStockError(message: string | null | undefined): boolean {
    const m = (message ?? '').toLowerCase();
    return m.includes('out of stock') || m.includes('insufficient');
  }

  private _providerFor(method: string): string {
    switch (method) {
      case 'VNPay': {
        return 'VNPay';
      }
      default: {
        return 'Sandbox';
      }
    }
  }

  private _initiatePayment(invoiceId: string, code: string): void {
    const returnUrl = `${window.location.origin}/booking/payment-return?invoiceId=${encodeURIComponent(invoiceId)}`;
    const request = PaymentServiceAgent.InitiatePaymentRequest.fromJS({
      invoiceId,
      provider: this._providerFor(this.paymentMethod),
      returnUrl,
    });
    this._paymentService.initiatePayment(request).subscribe({
      next: (init) => {
        if (init?.alreadyPaid) {
          this._showSuccess(code, invoiceId);
          return;
        }
        if (init?.redirectUrl) {
          window.location.href = init.redirectUrl;
          return;
        }
        this._confirmSandbox(invoiceId, init?.paymentReference ?? '', code);
      },
      error: (err) => {
        this.error = this._err(err, this._translate.instant('booking.errors.paymentFailed'));
        this.loading = false;
        this._cdr.markForCheck();
      },
    });
  }

  private _confirmSandbox(invoiceId: string, paymentReference: string, code: string): void {
    const request = PaymentServiceAgent.ConfirmPaymentRequest.fromJS({
      invoiceId,
      paymentReference,
    });
    this._paymentService.confirmPayment(request).subscribe({
      next: () => {
        this._showSuccess(code, invoiceId);
      },
      error: (err) => {
        this.error = this._err(err, this._translate.instant('booking.errors.paymentFailed'));
        this.loading = false;
        this._cdr.markForCheck();
      },
    });
  }

  private _showSuccess(code: string, invoiceId?: string): void {
    this.bookingCode = code;
    this.bookingSuccess = true;
    this.loading = false;
    this._cdr.markForCheck();
    if (!invoiceId) {
      return;
    }
    this._paymentService.getInvoice(invoiceId).subscribe({
      next: (inv) => {
        this.ticketQrs = (inv?.tickets ?? [])
          .filter((t) => !!t.qrCode)
          .map((t) => ({ seatLabel: t.seatLabel ?? '', qrCode: t.qrCode as string }));
        this._cdr.markForCheck();
      },
      error: () => {
        /* The ticket QRs are also in the e-mail and the profile page. */
      },
    });
  }

  private _err(e: unknown, fallback: string): string {
    const x = (e as { error?: { error?: string; message?: string } | string } | null | undefined)
      ?.error;
    if (typeof x === 'string') {
      return x || fallback;
    }
    return x?.error || x?.message || fallback;
  }

  goHome(): void {
    this._router.navigate(['/']);
  }

  goProfile(): void {
    this._router.navigate(['/profile']);
  }
}
