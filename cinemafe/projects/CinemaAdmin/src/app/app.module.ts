import { NgModule, inject, isDevMode, provideAppInitializer } from '@angular/core';
import { BrowserModule } from '@angular/platform-browser';
import { provideNativeDateAdapter } from '@angular/material/core';
import { provideAnimationsAsync } from '@angular/platform-browser/animations/async';
import { RouterModule } from '@angular/router';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { StoreModule } from '@ngrx/store';
import { EffectsModule } from '@ngrx/effects';
import { provideStoreDevtools } from '@ngrx/store-devtools';
import {
  CinemaLibModule,
  authReducer,
  moviesReducer,
  searchReducer,
  loadingReducer,
  AuthEffects,
  MoviesEffects,
  NotificationEffects,
  authInterceptor,
  errorInterceptor,
  API_BASE_URL,
  HUB_BASE_URL,
  CinemaServiceAgent,
  IdentityServiceAgent,
  PaymentServiceAgent,
  provideCinemaSvgIcons,
  provideCinemaTranslation,
  ThemeService,
} from 'CinemaLib';
import { environment } from '../environments/environment';
import { routes } from './app.routes';
import { App } from './app';

@NgModule({
  imports: [
    App,
    BrowserModule,
    RouterModule.forRoot(routes),
    CinemaLibModule,
    StoreModule.forRoot({
      auth: authReducer,
      movies: moviesReducer,
      searchState: searchReducer,
      loading: loadingReducer,
    }),
    EffectsModule.forRoot([AuthEffects, MoviesEffects, NotificationEffects]),
  ],
  providers: [
    // Animations engine loads lazily (a separate chunk) instead of in the initial bundle.
    provideAnimationsAsync(),
    // Devtools instrumentation only in dev builds — it keeps 25 state snapshots in memory.
    ...(isDevMode() ? [provideStoreDevtools({ maxAge: 25 })] : []),
    // The root no longer pulls the whole SharedModule (and its MatNativeDateModule) in, so provide the date adapter
    // that dialogs opened from root-level services and the lazy datepickers rely on.
    provideNativeDateAdapter(),
    provideHttpClient(withInterceptors([authInterceptor, errorInterceptor])),
    provideCinemaTranslation(),
    provideAppInitializer(() => inject(ThemeService).init()),
    ...provideCinemaSvgIcons(),
    { provide: API_BASE_URL, useValue: environment.apiUrl },
    { provide: HUB_BASE_URL, useValue: environment.hubUrl },
    { provide: CinemaServiceAgent.CINEMA_BASE_URL, useValue: environment.apiUrl },
    { provide: IdentityServiceAgent.IDENTITY_BASE_URL, useValue: environment.apiUrl },
    { provide: PaymentServiceAgent.PAYMENT_BASE_URL, useValue: environment.apiUrl },
    CinemaServiceAgent.HttpService,
    IdentityServiceAgent.HttpService,
    PaymentServiceAgent.HttpService,
  ],
  bootstrap: [App],
})
export class AppModule {}
