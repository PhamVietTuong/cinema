import {
  AfterViewInit,
  ChangeDetectorRef,
  Component,
  ElementRef,
  ViewChild,
  inject,
} from '@angular/core';
import { HttpClient } from '@angular/common/http';
import {
  AbstractControl,
  FormBuilder,
  FormGroup,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { Store } from '@ngrx/store';
import {
  SharedModule,
  login,
  loginSuccess,
  selectAuthLoading,
  selectAuthError,
  selectAwaitingTwoFactor,
  AuthResponse,
} from 'CinemaLib';
import { TranslateService } from '@ngx-translate/core';
import { environment } from '../../../../environments/environment';

/** The slice of Google Identity Services this screen uses; the script is loaded in index.html. */
interface GoogleIdentityServices {
  accounts?: {
    id?: {
      initialize(config: { client_id: string; callback: (resp: { credential: string }) => void }): void;
      renderButton(
        parent: HTMLElement,
        options: { theme: string; size: string; width: number },
      ): void;
    };
  };
}

/** The slice of the Facebook JS SDK this screen uses; it is loaded on demand by `_ensureFbSdk`. */
interface FacebookSdk {
  init(config: { appId: string; cookie: boolean; xfbml: boolean; version: string }): void;
  login(
    callback: (resp: { authResponse?: { accessToken?: string } }) => void,
    options: { scope: string },
  ): void;
}

interface FacebookWindow extends Window {
  FB?: FacebookSdk;
  fbAsyncInit?: () => void;
}

// Provided by the Google Identity Services script loaded in index.html.
declare const google: GoogleIdentityServices | undefined;

// Accepts either an email or a phone number (the backend logs in with either).
function emailOrPhoneValidator(control: AbstractControl): ValidationErrors | null {
  const value = (control.value ?? '').trim();
  if (!value) return null; // `required` reports the empty case.
  const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const phoneRe = /^\+?\d[\d\s-]{7,}$/;
  return emailRe.test(value) || phoneRe.test(value) ? null : { emailOrPhone: true };
}

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [SharedModule],
  templateUrl: './login.component.html',
  styleUrl: './login.component.scss',
})
export class LoginComponent implements AfterViewInit {
  private _store = inject(Store);
  private _fb = inject(FormBuilder);
  private _http = inject(HttpClient);
  private _cdr = inject(ChangeDetectorRef);
  private _translate = inject(TranslateService);

  @ViewChild('googleBtn') googleBtn?: ElementRef<HTMLElement>;

  hidePass = true;
  capsLockOn = false;
  verifying = false;
  otpError: string | null = null;
  googleError: string | null = null;
  googleEnabled = !!environment.googleClientId;
  facebookError: string | null = null;
  facebookEnabled = !!environment.facebookAppId;
  private _fbReady?: Promise<void>;

  loading$: Observable<boolean> = this._store.select(selectAuthLoading);
  error$: Observable<string | null> = this._store.select(selectAuthError);
  awaitingTwoFactor$: Observable<boolean> = this._store.select(selectAwaitingTwoFactor);
  /** Negations derived here rather than in the template: `!(obs | async)` reads as true before the
   * stream's first emission, which is not what these flags mean. */
  showCredentialsForm$: Observable<boolean> = this.awaitingTwoFactor$.pipe(map((v) => !v));
  idle$: Observable<boolean> = this.loading$.pipe(map((v) => !v));

  form: FormGroup = this._fb.group({
    emailOrPhone: ['', [Validators.required, emailOrPhoneValidator]],
    password: ['', [Validators.required]],
    rememberMe: [false],
  });

  otpForm: FormGroup = this._fb.group({
    code: ['', [Validators.required, Validators.pattern(/^\d{6}$/)]],
  });

  onSubmit(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const { emailOrPhone, password, rememberMe } = this.form.value;
    this._store.dispatch(login({ request: { emailOrPhone, password }, rememberMe }));
  }

  // Second step: exchange the emailed 6-digit code for a token.
  verifyOtp(): void {
    if (this.otpForm.invalid) {
      this.otpForm.markAllAsTouched();
      return;
    }
    this.verifying = true;
    this.otpError = null;
    this._http
      .post(`${environment.apiUrl}/api/Identity/VerifyTwoFactor`, {
        emailOrPhone: this.form.value.emailOrPhone,
        code: this.otpForm.value.code,
      })
      .subscribe({
        next: (response: AuthResponse) =>
          this._store.dispatch(loginSuccess({ response, rememberMe: this.form.value.rememberMe })),
        error: () => {
          this.verifying = false;
          this.otpError = this._translate.instant('auth.login.otpError');
          this._cdr.markForCheck();
        },
      });
  }

  onPasswordKey(event: KeyboardEvent): void {
    this.capsLockOn = event.getModifierState?.('CapsLock') ?? false;
  }

  ngAfterViewInit(): void {
    if (this.googleEnabled) this._initGoogle();
  }

  // The GIS script may not be ready yet; retry briefly until `google.accounts.id` exists.
  private _initGoogle(retries = 20): void {
    if (typeof google === 'undefined' || !google.accounts?.id) {
      if (retries > 0) {
        setTimeout(() => this._initGoogle(retries - 1), 150);
      }
      return;
    }
    google.accounts.id.initialize({
      client_id: environment.googleClientId,
      callback: (resp: { credential: string }) => this._onGoogleCredential(resp),
    });
    if (this.googleBtn) {
      // Fluid: fit the container on narrow phones (GIS accepts 200-400px), 360px max elsewhere.
      const available =
        this.googleBtn.nativeElement.getBoundingClientRect().width ||
        this.googleBtn.nativeElement.parentElement?.clientWidth ||
        360;
      const width = Math.max(200, Math.min(360, Math.floor(available)));
      google.accounts.id.renderButton(this.googleBtn.nativeElement, {
        theme: 'outline',
        size: 'large',
        width,
      });
    }
  }

  // Lazily loads the Facebook JS SDK and initialises it with the configured app id.
  private _ensureFbSdk(): Promise<void> {
    if (this._fbReady) {
      return this._fbReady;
    }
    this._fbReady = new Promise<void>((resolve) => {
      const w = window as FacebookWindow;
      if (w.FB) {
        resolve();
        return;
      }
      w.fbAsyncInit = () => {
        w.FB!.init({
          appId: environment.facebookAppId,
          cookie: true,
          xfbml: false,
          version: 'v19.0',
        });
        resolve();
      };
      const s = document.createElement('script');
      s.src = 'https://connect.facebook.net/en_US/sdk.js';
      s.async = true;
      s.defer = true;
      document.body.appendChild(s);
    });
    return this._fbReady;
  }

  loginWithFacebook(): void {
    this.facebookError = null;
    this._ensureFbSdk().then(() => {
      (window as FacebookWindow).FB!.login(
        (resp) => {
          const token = resp?.authResponse?.accessToken;
          if (!token) {
            return;
          } // user cancelled
          this._http
            .post(`${environment.apiUrl}/api/Identity/FacebookLogin`, { accessToken: token })
            .subscribe({
              next: (response: AuthResponse) =>
                this._store.dispatch(
                  loginSuccess({ response, rememberMe: this.form.value.rememberMe }),
                ),
              error: () => {
                this.facebookError = this._translate.instant('auth.login.facebookError');
                this._cdr.markForCheck();
              },
            });
        },
        { scope: 'public_profile,email' },
      );
    });
  }

  private _onGoogleCredential(resp: { credential: string }): void {
    this.googleError = null;
    this._http
      .post(`${environment.apiUrl}/api/Identity/GoogleLogin`, { idToken: resp.credential })
      .subscribe({
        next: (response: AuthResponse) =>
          this._store.dispatch(loginSuccess({ response, rememberMe: this.form.value.rememberMe })),
        error: () => {
          this.googleError = this._translate.instant('auth.login.googleError');
          this._cdr.markForCheck();
        },
      });
  }
}
