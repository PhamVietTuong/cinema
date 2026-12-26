import {
  ChangeDetectorRef,
  Component,
  OnInit,
  ChangeDetectionStrategy,
  inject,
} from '@angular/core';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import {
  MatDialogRef,
  MAT_DIALOG_DATA,
  MatDialogTitle,
  MatDialogContent,
  MatDialogActions,
} from '@angular/material/dialog';
import { CinemaServiceAgent } from 'CinemaLib';
import { renderTemplatePreview } from './template-preview';
import { CdkScrollable } from '@angular/cdk/scrolling';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { TranslatePipe } from '@ngx-translate/core';

export interface TemplatePreviewDialogData {
  template: CinemaServiceAgent.TemplateDTO;
}

/** Read-only preview of an email template rendered with sample booking data. */
@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-template-preview-dialog',
  template: `
    <div mat-dialog-title class="dialog-title">
      {{ 'templates.preview' | translate }}: {{ name }}
    </div>
    <mat-dialog-content>
      <!-- Sandboxed with no permissions: the body is admin-authored HTML. -->
      @if (previewHtml) {
        <iframe
          sandbox=""
          [srcdoc]="previewHtml"
          title="preview"
          style="width: 100%; height: 640px; border: 1px solid #e0d6c6; border-radius: 8px; background: #fff;"
        ></iframe>
      }
    </mat-dialog-content>
    <div mat-dialog-actions class="dialog-actions">
      <button mat-raised-button type="button" (click)="close()">
        {{ 'common.close' | translate }}
      </button>
    </div>
    <button mat-icon-button type="button" class="dialog-close-btn" (click)="close()">
      <mat-icon>close</mat-icon>
    </button>
  `,
  imports: [
    MatDialogTitle,
    CdkScrollable,
    MatDialogContent,
    MatDialogActions,
    MatButton,
    MatIconButton,
    MatIcon,
    TranslatePipe,
  ],
})
export class TemplatePreviewDialog implements OnInit {
  private _dialogRef = inject<MatDialogRef<TemplatePreviewDialog>>(MatDialogRef);
  private _sanitizer = inject(DomSanitizer);
  private _cd = inject(ChangeDetectorRef);
  private _data = inject<TemplatePreviewDialogData>(MAT_DIALOG_DATA);

  readonly name: string;
  previewHtml: SafeHtml | null = null;

  constructor() {
    const _data = this._data;

    this.name = _data.template.name ?? '';
  }

  async ngOnInit(): Promise<void> {
    const html = await renderTemplatePreview(this._data.template.body ?? '', true);
    this.previewHtml = this._sanitizer.bypassSecurityTrustHtml(html);
    this._cd.markForCheck();
  }

  close(): void {
    this._dialogRef.close();
  }
}
