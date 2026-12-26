import { Component, OnInit, Type, inject, signal } from '@angular/core';
import { Observable } from 'rxjs';
import { filter, map } from 'rxjs/operators';
import { Store } from '@ngrx/store';
import {
  Router,
  NavigationEnd,
  NavigationStart,
  NavigationCancel,
  NavigationError,
} from '@angular/router';
import {
  selectIsAuthenticated,
  selectCurrentUser,
  loadUserFromStorage,
  logout,
  ThemeService,
  UserProfile,
} from 'CinemaLib';
import { CinemaLibModule } from 'CinemaLib';
import { SplashBannerService } from './shared/splash-banner/splash-banner.service';
import { SearchBoxComponent } from './shared/search-box/search-box.component';
import { BackToTopComponent } from './shared/back-to-top/back-to-top.component';

/** Position of a booking URL in the seats -> checkout -> payment-return flow, or 0 outside it. */
function bookingStep(url: string): number {
  const path = url.split(/[?#]/)[0];
  const steps = ['/booking/seats', '/booking/checkout', '/booking/payment-return'];
  return steps.findIndex((s) => path.startsWith(s)) + 1;
}

/** 'forward' / 'back' when moving between two booking steps, otherwise null (plain cross-fade). */
export function bookingStepDirection(from: string, to: string): 'forward' | 'back' | null {
  const a = bookingStep(from);
  const b = bookingStep(to);
  if (!a || !b || a === b) {
    return null;
  }
  return b > a ? 'forward' : 'back';
}

@Component({
  selector: 'app-root',
  imports: [CinemaLibModule, SearchBoxComponent, BackToTopComponent],
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App implements OnInit {
  private _store = inject(Store);
  private _router = inject(Router);
  private _splashBanner = inject(SplashBannerService);

  isAuth$: Observable<boolean>;
  /** The negation of `isAuth$`, derived here rather than in the template: `!(isAuth$ | async)` reads
   * as true before the stream's first emission, which is not what "signed out" means. */
  isGuest$: Observable<boolean>;
  user$: Observable<UserProfile | null>;

  /** The assistant widget, loaded in an idle slot after startup so it stays out of the initial bundle
   * (an `@defer` block can't split it: this root component lives in an NgModule). */
  readonly chatbot = signal<Type<unknown> | null>(null);

  /** Mobile nav menu open state. */
  menuOpen = false;

  /** Dark/light state — persisted and applied to <html data-theme> by the service. */
  readonly theme = inject(ThemeService);

  constructor() {
    this.isAuth$ = this._store.select(selectIsAuthenticated);
    this.isGuest$ = this.isAuth$.pipe(map((signedIn) => !signedIn));
    this.user$ = this._store.select(selectCurrentUser);
    // Close the mobile menu after navigating.
    this._router.events.pipe(filter((e) => e instanceof NavigationEnd)).subscribe(() => {
      this.menuOpen = false;
    });
    // Booking steps slide sideways instead of cross-fading (CSS keys off html[data-vt-dir]).
    this._router.events.subscribe((e) => {
      if (e instanceof NavigationStart) {
        const dir = bookingStepDirection(this._router.url, e.url);
        if (dir) {
          document.documentElement.dataset['vtDir'] = dir;
        } else {
          delete document.documentElement.dataset['vtDir'];
        }
      } else if (
        e instanceof NavigationEnd ||
        e instanceof NavigationCancel ||
        e instanceof NavigationError
      ) {
        // Router starts the view transition after resolving, so wait for it before clearing the direction.
        setTimeout(() => {
          delete document.documentElement.dataset['vtDir'];
        }, 600);
      }
    });
  }

  ngOnInit(): void {
    this._store.dispatch(loadUserFromStorage());
    this._splashBanner.init();
    this._loadChatbotWhenIdle();
    // Compact topbar once scrolled. Toggles a class directly on the element (no change detection) —
    // the app is zoneless and this is purely visual.
    window.addEventListener(
      'scroll',
      () => {
        const bar = document.querySelector<HTMLElement>('.topbar');
        bar?.classList.toggle('is-scrolled', window.scrollY > 24);
        const max = document.documentElement.scrollHeight - window.innerHeight;
        bar?.style.setProperty(
          '--cu-scroll',
          String(max > 0 ? Math.min(window.scrollY / max, 1) : 0),
        );
      },
      { passive: true },
    );
  }

  private _loadChatbotWhenIdle(): void {
    const load = () =>
      import('./shared/chatbot/chatbot.component').then((m) =>
        this.chatbot.set(m.ChatbotComponent),
      );
    const idle = (window as { requestIdleCallback?: (cb: () => void) => number })
      .requestIdleCallback;
    if (idle) {
      idle.call(window, () => {
        void load();
      });
    } else {
      setTimeout(() => {
        void load();
      }, 1500);
    }
  }

  toggleMenu(): void {
    this.menuOpen = !this.menuOpen;
  }
  closeMenu(): void {
    this.menuOpen = false;
  }

  /** mat-sidenav emits this on any open/close (backdrop click, escape key, or our own toggle). */
  onSidenavOpenedChange(opened: boolean): void {
    this.menuOpen = opened;
  }

  toggleTheme(): void {
    this.theme.toggle();
  }

  doLogout(): void {
    this.menuOpen = false;
    this._store.dispatch(logout());
  }
}
