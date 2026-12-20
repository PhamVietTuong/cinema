import { ChangeDetectionStrategy, Component, computed, effect, input, signal } from '@angular/core';

/**
 * Renders `value` as a QR code image (data URL, so it also prints reliably).
 * Usage: `<cl-qr-code [value]="ticket.qrCode" [size]="160" />`
 */
@Component({
  selector: 'cl-qr-code',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './qr-code.component.html',
  styleUrl: './qr-code.component.scss',
})
export class QrCodeComponent {
  /** Text encoded in the code. Empty renders nothing. */
  readonly value = input<string | null | undefined>('');
  /** Edge length in CSS pixels. */
  readonly size = input(160);
  /** Quiet-zone width in modules. */
  readonly margin = input(1);
  /** Accessible text of the image. */
  readonly alt = input('QR');

  protected readonly dataUrl = signal('');
  private readonly _text = computed(() => (this.value() ?? '').trim());
  private _seq = 0;

  constructor() {
    effect(() => {
      const text = this._text();
      const width = this.size();
      const margin = this.margin();
      const seq = ++this._seq;
      if (!text) {
        this.dataUrl.set('');
        return;
      }
      // Lazy: the qrcode library (~25 kB) is only fetched when a QR is actually shown.
      import('qrcode')
        // qrcode is CommonJS: a production build exposes it only as `default` (no named exports), dev as both.
        .then(mod => (mod.default ?? mod).toDataURL(text, { margin, width }))
        .then(url => {
          if (seq === this._seq) {
            this.dataUrl.set(url);
          }
        })
        .catch(() => {
          if (seq === this._seq) {
            this.dataUrl.set('');
          }
        });
    });
  }
}
