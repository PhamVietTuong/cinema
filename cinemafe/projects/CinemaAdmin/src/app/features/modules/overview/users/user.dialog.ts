import { ChangeDetectorRef, Component, inject } from '@angular/core';
import { FormBuilder, FormGroup, Validators, ReactiveFormsModule } from '@angular/forms';
import { Store } from '@ngrx/store';
import {
  MatDialogRef,
  MAT_DIALOG_DATA,
  MatDialogTitle,
  MatDialogContent,
  MatDialogActions,
} from '@angular/material/dialog';
import { TranslateService, TranslatePipe } from '@ngx-translate/core';
import {
  IdentityServiceAgent,
  CinemaServiceAgent,
  showLoading,
  hideLoading,
  showSuccess,
  showException,
  THEATER_SCOPED_ROLES,
  LookupCacheService,
  VN_PHONE_PATTERN,
} from 'CinemaLib';
import { CdkScrollable } from '@angular/cdk/scrolling';
import { MatFormField, MatError } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { MatSelect, MatOption } from '@angular/material/select';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';

type Dto = IdentityServiceAgent.UserDTO;

export interface UserDialogData {
  user: Dto | null;
  /** When set (e.g. opened from a cinema's Staff tab), the theater field is pre-filled and locked to this id. */
  lockedTheaterId?: string;
}

/** Create/edit form for a user account, opened via MatDialog. Resolves `true` on save, `false` on cancel. */
@Component({
  selector: 'app-user-dialog',
  templateUrl: './user.dialog.html',
  imports: [
    MatDialogTitle,
    ReactiveFormsModule,
    CdkScrollable,
    MatDialogContent,
    MatFormField,
    MatInput,
    MatError,
    MatSelect,
    MatOption,
    MatDialogActions,
    MatButton,
    MatIconButton,
    MatIcon,
    TranslatePipe,
  ],
})
export class UserDialog {
  private _identity = inject(IdentityServiceAgent.HttpService);
  private _cinema = inject(CinemaServiceAgent.HttpService);
  private _fb = inject(FormBuilder);
  private _store = inject<Store<any>>(Store);
  private _dialogRef = inject<MatDialogRef<UserDialog, boolean>>(MatDialogRef);
  private _translate = inject(TranslateService);
  private _cd = inject(ChangeDetectorRef);

  private readonly _lookup = inject(LookupCacheService);
  readonly editingId: string | null;
  readonly lockedTheaterId: string | null;
  readonly statuses: { v: IdentityServiceAgent.UserStatus; label: string }[];
  userTypes: CinemaServiceAgent.UserTypeDTO[] = [];
  theaters: CinemaServiceAgent.TheaterDTO[] = [];
  form: FormGroup;

  constructor() {
    const data = inject<UserDialogData>(MAT_DIALOG_DATA);

    this.editingId = data.user?.id ?? null;
    this.lockedTheaterId = data.lockedTheaterId ?? null;
    this.statuses = [
      {
        v: IdentityServiceAgent.UserStatus.Active,
        label: this._translate.instant('users.status.active'),
      },
      {
        v: IdentityServiceAgent.UserStatus.Inactive,
        label: this._translate.instant('users.status.locked'),
      },
      {
        v: IdentityServiceAgent.UserStatus.Banned,
        label: this._translate.instant('users.status.banned'),
      },
    ];
    this.form = this._fb.group({
      name: [data.user?.name ?? '', Validators.required],
      email: [
        { value: data.user?.email ?? '', disabled: !!data.user },
        [Validators.required, Validators.email],
      ],
      phone: [data.user?.phone ?? '', [Validators.required, Validators.pattern(VN_PHONE_PATTERN)]],
      password: [
        { value: '', disabled: !!data.user },
        data.user ? [] : [Validators.required, Validators.minLength(6)],
      ],
      userTypeId: [data.user?.userTypeId ?? '', Validators.required],
      status: [data.user?.status ?? IdentityServiceAgent.UserStatus.Active, Validators.required],
      theaterId: [
        {
          value: data.user?.theaterId ?? this.lockedTheaterId ?? '',
          disabled: !!this.lockedTheaterId,
        },
      ],
    });

    this.form.controls['userTypeId'].valueChanges.subscribe(() => this._syncTheaterValidator());

    const paging = CinemaServiceAgent.PagingSearchDTO.fromJS({ pageIndex: 1, pageSize: 200 });
    this._cinema.getUserTypes(paging).subscribe((r) => {
      this.userTypes = r.results ?? [];
      this._syncTheaterValidator();
      this._cd.markForCheck();
    });
    this._lookup.theaters().subscribe((r) => {
      this.theaters = r.results ?? [];
      this._cd.markForCheck();
    });
  }

  private get _roleName(): string | undefined {
    return this.userTypes.find((t) => t.id === this.form.controls['userTypeId'].value)?.name;
  }

  /** The single theater applies only to theater-pinned roles (every staff role except Admin). */
  get needsTheater(): boolean {
    return THEATER_SCOPED_ROLES.includes(this._roleName ?? '');
  }

  private _syncTheaterValidator(): void {
    const ctrl = this.form.controls['theaterId'];
    if (this.needsTheater) {
      ctrl.setValidators(Validators.required);
    } else {
      ctrl.clearValidators();
      if (!this.lockedTheaterId) {
        ctrl.setValue('', { emitEvent: false });
      }
    }
    ctrl.updateValueAndValidity({ emitEvent: false });
  }

  save(): void {
    if (!this.form.valid) {
      this.form.markAllAsTouched();
      return;
    }
    const v = this.form.getRawValue();
    const theaterId = this.lockedTheaterId ?? (this.needsTheater ? v.theaterId : undefined);
    const save$ = this.editingId
      ? this._identity.updateUser(
          IdentityServiceAgent.UpdateUserRequest.fromJS({
            id: this.editingId,
            name: v.name,
            phone: v.phone,
            userTypeId: v.userTypeId,
            status: v.status,
            theaterId,
          }),
        )
      : this._identity.createUser(
          IdentityServiceAgent.CreateUserRequest.fromJS({
            name: v.name,
            email: v.email,
            phone: v.phone,
            password: v.password,
            userTypeId: v.userTypeId,
            status: v.status,
            theaterId,
          }),
        );

    this._store.dispatch(showLoading());
    save$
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
