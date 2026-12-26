import { ChangeDetectorRef, Component, OnDestroy, OnInit, inject } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { SharedModule, QrCodeComponent, PaymentServiceAgent, uniqueSeatLabels } from 'CinemaLib';
import { TranslateService } from '@ngx-translate/core';

type ReturnState = 'verifying' | 'success' | 'pending' | 'cancelled' | 'failed';

/** vnp_ResponseCode VNPay puts on the browser redirect when the payment succeeded. */
const VNPAY_SUCCESS_CODE = '00';

@Component({
  selector: 'app-payment-return',
  standalone: true,
  imports: [SharedModule, QrCodeComponent],
  templateUrl: './payment-return.component.html',
  styleUrl: './payment-return.component.scss',
})
export class PaymentReturnComponent implements OnInit, OnDestroy {
  private _route = inject(ActivatedRoute);
  private _router = inject(Router);
  private _payment = inject(PaymentServiceAgent.HttpService);
  private _cdr = inject(ChangeDetectorRef);
  private _translate = inject(TranslateService);

  /** How long, and how often, we re-check the invoice before giving up. */
  private static readonly POLL_INTERVAL_MS = 2000;
  private static readonly MAX_ATTEMPTS = 15; // ~30s total

  readonly InvoiceStatus = PaymentServiceAgent.InvoiceStatus;

  /** 12 confetti pieces fired in a ring around the success tick (pure CSS). */
  readonly confetti = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  state: ReturnState = 'verifying';
  invoiceId = '';
  invoice: PaymentServiceAgent.InvoiceDTO | null = null;
  bookingCode = '';

  private _attempts = 0;
  private _timer: ReturnType<typeof setTimeout> | null = null;

  ngOnInit(): void {
    this.invoiceId = this._route.snapshot.queryParamMap.get('invoiceId') ?? '';
    if (!this.invoiceId) {
      // Nothing to verify against — send the user to their bookings.
      this.state = 'pending';
      this._cdr.markForCheck();
      return;
    }
    // The redirect carries VNPay's own verdict. It is only used to explain the outcome sooner: it never marks
    // anything Paid (only the signed IPN does), and the invoice is left as it is (it keeps its seats and points
    // until it is paid or expires). A non-"00" code (user pressed cancel, card declined, ...) means no money was
    // taken, so polling for 30 seconds and then saying "we haven't confirmed your payment" only confuses people.
    const gatewayCode = this._route.snapshot.queryParamMap.get('vnp_ResponseCode');
    if (gatewayCode && gatewayCode !== VNPAY_SUCCESS_CODE) {
      this.state = 'failed';
      this._cdr.markForCheck();
      return;
    }
    // Ask the server to settle the invoice before polling. This is safe by design: ConfirmPayment
    // is owner-scoped and defers to the gateway's VerifyPaymentAsync, which every real provider
    // refuses — only the dev Sandbox approves, precisely so local dev needs no live callback.
    // Without this nothing ever settles a Sandbox payment, so a booking sat Pending until the
    // reaper cancelled it and no one could complete a purchase outside production.
    this._payment
      .confirmPayment(
        PaymentServiceAgent.ConfirmPaymentRequest.fromJS({
          invoiceId: this.invoiceId,
          paymentReference: this._route.snapshot.queryParamMap.get('reference') ?? '',
        }),
      )
      .subscribe({
        next: () => this._poll(),
        error: () => this._poll(), // real providers reject; the gateway callback settles those
      });
  }

  ngOnDestroy(): void {
    if (this._timer) {
      clearTimeout(this._timer);
    }
  }

  private _poll(): void {
    this._attempts++;
    this._payment.getInvoice(this.invoiceId).subscribe({
      next: (inv) => {
        this.invoice = inv;
        if (inv?.status === this.InvoiceStatus.Paid) {
          this._onPaid(inv);
          return;
        }
        if (
          inv?.status === this.InvoiceStatus.Cancelled ||
          inv?.status === this.InvoiceStatus.Failed
        ) {
          // The booking expired or the payment failed: it will never turn Paid, so stop polling instead of
          // showing "payment pending" for 30 seconds and then a misleading "we haven't confirmed yet".
          this.state = 'cancelled';
          this._cdr.markForCheck();
          return;
        }
        this._scheduleNext();
      },
      error: () => {
        this._scheduleNext();
      },
    });
  }

  private _scheduleNext(): void {
    if (this._attempts >= PaymentReturnComponent.MAX_ATTEMPTS) {
      // Still not confirmed within the window — treat as pending/failed.
      this.state = 'pending';
      this._cdr.markForCheck();
      return;
    }
    this._timer = setTimeout(() => {
      this._poll();
    }, PaymentReturnComponent.POLL_INTERVAL_MS);
  }

  private _onPaid(inv: PaymentServiceAgent.InvoiceDTO): void {
    this.state = 'success';
    this.bookingCode = inv.code ?? inv.id ?? '';
    this._cdr.markForCheck();
  }

  get seatLabels(): string[] {
    return uniqueSeatLabels((this.invoice?.tickets ?? []).map((t) => t.seatLabel ?? ''));
  }

  /** Movie / theater / room / showtime are the same on every ticket of one invoice, so read the first. */
  get firstTicket(): PaymentServiceAgent.InvoiceTicketDTO | undefined {
    return this.invoice?.tickets?.[0];
  }

  get ticketTypes(): string {
    return [
      ...new Set(
        (this.invoice?.tickets ?? [])
          .map((t) => t.patronCategoryName)
          .filter((n): n is string => !!n),
      ),
    ].join(', ');
  }

  get foodSummary(): string {
    return (this.invoice?.foods ?? []).map((f) => `${f.quantity} × ${f.foodName}`).join(' · ');
  }

  goProfile(): void {
    this._router.navigate(['/profile']);
  }

  goHome(): void {
    this._router.navigate(['/']);
  }
}
