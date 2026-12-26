import { ChangeDetectorRef, Component, inject } from '@angular/core';
import { ADMIN_UI } from '../../../../shared/admin-ui';
import { FormBuilder, FormGroup, Validators } from '@angular/forms';
import { Store } from '@ngrx/store';
import { MatDialogRef, MAT_DIALOG_DATA } from '@angular/material/dialog';
import {
  CinemaServiceAgent,
  showLoading,
  hideLoading,
  showSuccess,
  showException,
} from 'CinemaLib';
import { ImageUploadService } from '../../../../shared/image-upload.service';
import { toDateInput } from '../../../../shared/date-input';

type Dto = CinemaServiceAgent.NewsDTO;

export interface NewsDialogData {
  news: Dto | null;
}

/** Create/edit form for a news article, opened via MatDialog. Resolves `true` on save, `false` on cancel. */
@Component({
  selector: 'app-news-dialog',
  templateUrl: './news.dialog.html',
  imports: [...ADMIN_UI],
})
export class NewsDialog {
  private _svc = inject(CinemaServiceAgent.HttpService);
  private _fb = inject(FormBuilder);
  private _store = inject(Store);
  private _upload = inject(ImageUploadService);
  private _cdr = inject(ChangeDetectorRef);
  private _dialogRef = inject<MatDialogRef<NewsDialog, boolean>>(MatDialogRef);

  readonly editingId: string | null;
  form: FormGroup;

  uploading = false;
  uploadError = '';

  constructor() {
    const data = inject<NewsDialogData>(MAT_DIALOG_DATA);

    this.editingId = data.news?.id ?? null;
    this.form = this._fb.group({
      title: [data.news?.title ?? '', Validators.required],
      author: [data.news?.author ?? ''],
      publishedAt: [toDateInput(data.news?.publishedAt)],
      thumbnailUrl: [data.news?.thumbnailUrl ?? ''],
      content: [data.news?.content ?? '', Validators.required],
      isPublished: [data.news?.isPublished ?? false],
    });
  }

  onPickImage(event: Event, controlName: string): void {
    const file = (event.target as HTMLInputElement).files?.[0];
    if (!file) {
      return;
    }
    this.uploading = true;
    this.uploadError = '';
    this._upload.upload(file).subscribe({
      next: (url) => {
        this.form.patchValue({ [controlName]: url });
        this.uploading = false;
        this._cdr.markForCheck();
      },
      error: () => {
        this.uploadError = 'Tải ảnh thất bại.';
        this.uploading = false;
        this._cdr.markForCheck();
      },
    });
  }

  save(): void {
    if (!this.form.valid) {
      this.form.markAllAsTouched();
      return;
    }
    const v = this.form.value;
    const obs = this.editingId
      ? this._svc.updateNews(
          CinemaServiceAgent.UpdateNewsRequest.fromJS({ ...v, id: this.editingId }),
        )
      : this._svc.createNews(CinemaServiceAgent.CreateNewsRequest.fromJS(v));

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
