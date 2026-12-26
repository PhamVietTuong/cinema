import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { provideMockStore } from '@ngrx/store/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { of } from 'rxjs';
import { CinemaServiceAgent, SharedModule } from 'CinemaLib';
import { App, bookingStepDirection } from './app';
import { ChatbotComponent } from './shared/chatbot/chatbot.component';
import { SearchBoxComponent } from './shared/search-box/search-box.component';
import { BackToTopComponent } from './shared/back-to-top/back-to-top.component';

describe('App', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      // App is standalone and brings its own template scope; ChatbotComponent is loaded at runtime
      // through ngComponentOutlet, so it is listed here rather than in the component's own imports.
      imports: [
        NoopAnimationsModule,
        SharedModule,
        ChatbotComponent,
        SearchBoxComponent,
        BackToTopComponent,
        App,
      ],
      providers: [
        provideRouter([]),
        provideMockStore(),
        // The template uses SharedModule's TranslatePipe, which needs TranslateService. Provided
        // without a loader on purpose: the app's provideCinemaTranslation() fetches
        // /assets/i18n/*.json over HTTP, which has no place in a unit test. Missing keys fall
        // through to the key itself.
        provideTranslateService({ fallbackLang: 'vi' }),
        // SplashBannerService (started from App.ngOnInit) calls getActiveSplashBanner() — stub it
        // rather than hitting a real backend.
        {
          provide: CinemaServiceAgent.HttpService,
          useValue: { getActiveSplashBanner: () => of([]) },
        },
      ],
    }).compileComponents();
  });

  it('should create the app', () => {
    const fixture = TestBed.createComponent(App);
    expect(fixture.componentInstance).toBeTruthy();
  });

  it('should expose isAuth$ and user$ observables', () => {
    const fixture = TestBed.createComponent(App);
    const app = fixture.componentInstance;
    expect(app.isAuth$).toBeDefined();
    expect(app.user$).toBeDefined();
  });
});

describe('bookingStepDirection', () => {
  it('slides forward from seats to checkout and back again', () => {
    expect(bookingStepDirection('/booking/seats?showTimeId=1', '/booking/checkout')).toBe(
      'forward',
    );
    expect(bookingStepDirection('/booking/checkout', '/booking/seats')).toBe('back');
  });

  it('uses the plain cross-fade outside the booking flow or within one step', () => {
    expect(bookingStepDirection('/', '/booking/seats')).toBeNull();
    expect(bookingStepDirection('/booking/checkout', '/movies')).toBeNull();
    expect(bookingStepDirection('/booking/seats?a=1', '/booking/seats?a=2')).toBeNull();
  });
});
