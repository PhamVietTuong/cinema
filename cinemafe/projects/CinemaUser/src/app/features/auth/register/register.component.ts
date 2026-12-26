import { Component, inject } from '@angular/core';
import { FormBuilder, FormGroup, Validators } from '@angular/forms';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { Store } from '@ngrx/store';
import {
  SharedModule,
  register,
  selectAuthLoading,
  selectAuthError,
  VN_PHONE_PATTERN,
  passwordsMatch,
  RegisterRequest,
} from 'CinemaLib';

@Component({
  selector: 'app-register',
  standalone: true,
  imports: [SharedModule],
  templateUrl: './register.component.html',
  styleUrl: './register.component.scss',
})
export class RegisterComponent {
  private _store = inject(Store);
  private _fb = inject(FormBuilder);

  loading$: Observable<boolean>;
  /** Derived here rather than negated in the template: `!(loading$ | async)` reads as true before
   * the stream's first emission, which is not what "not submitting" means. */
  idle$: Observable<boolean>;
  error$: Observable<string | null>;
  form: FormGroup;

  constructor() {
    this.loading$ = this._store.select(selectAuthLoading);
    this.idle$ = this.loading$.pipe(map((loading) => !loading));
    this.error$ = this._store.select(selectAuthError);
    this.form = this._fb.group(
      {
        name: ['', Validators.required],
        email: ['', [Validators.required, Validators.email]],
        phone: ['', [Validators.required, Validators.pattern(VN_PHONE_PATTERN)]],
        password: ['', [Validators.required, Validators.minLength(8)]],
        confirmPassword: ['', Validators.required],
      },
      { validators: passwordsMatch() },
    );
  }

  onSubmit(): void {
    if (this.form.valid) {
      // Send the whole form, confirmPassword included: RegisterRequest declares it
      // [Required] + [Compare(Password)], so stripping it here fails validation with a 400.
      this._store.dispatch(register({ request: this.form.value as RegisterRequest }));
    } else {
      this.form.markAllAsTouched();
    }
  }
}
