import {
  ChangeDetectorRef,
  Component,
  DestroyRef,
  OnInit,
  inject,
  ChangeDetectionStrategy,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable } from 'rxjs';
import { Store } from '@ngrx/store';
import {
  SharedModule,
  CinemaServiceAgent,
  DialogService,
  PromotionEligibilityValues,
  loadNowShowing,
  loadComingSoon,
  stripHtml,
  Movie,
  selectNowShowing,
  selectComingSoon,
  selectMoviesLoading,
} from 'CinemaLib';
import { MovieCardComponent } from '../../../../shared/movie-card/movie-card.component';
import { SiteFooterComponent } from '../../../../shared/site-footer/site-footer.component';
import { ScrollRowComponent } from '../../../../shared/scroll-row/scroll-row.component';
import { RevealOnScrollDirective } from '../../../../shared/reveal-on-scroll.directive';
import { CountUpDirective } from '../../../../shared/count-up.directive';
import { HeroMotionDirective } from '../../../../shared/hero-motion.directive';
import { movieDetailCommands } from '../../../../shared/movie-route';
import { QuickBookingComponent } from '../../../../shared/quick-booking/quick-booking.component';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-home',
  standalone: true,
  imports: [
    SharedModule,
    MovieCardComponent,
    SiteFooterComponent,
    ScrollRowComponent,
    RevealOnScrollDirective,
    CountUpDirective,
    HeroMotionDirective,
    QuickBookingComponent,
  ],
  templateUrl: './home.component.html',
  styleUrl: './home.component.scss',
})
export class HomeComponent implements OnInit {
  private _store = inject(Store);

  private _cinema = inject(CinemaServiceAgent.HttpService);
  private _cdr = inject(ChangeDetectorRef);
  private _dialogs = inject(DialogService);
  private _destroyRef = inject(DestroyRef);

  readonly movieDetailCommands = movieDetailCommands;
  /** Movie descriptions are authored as rich-text HTML; the hero shows a clamped plain-text teaser. */
  readonly plainText = stripHtml;
  /** One dot per hero slide (up to 4); the active dot's sweep animation lasts HERO_INTERVAL_MS (7 s, see the scss). */
  heroDots: number[] = [0];
  heroIndex = 0;
  /** The first four now-showing movies; the hero is a carousel over them. */
  heroSlides: Movie[] = [];
  /** True while the pointer or keyboard focus is inside the hero (auto-advance waits). */
  heroPaused = false;
  private _heroTimer: ReturnType<typeof setInterval> | undefined;
  private _touchX: number | null = null;
  private readonly _reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  /** Static showcase of screening formats (marketing content, not a claim about a specific hall). */
  readonly formats = [
    { key: 'standard', tag: '2D', icon: 'movie' },
    { key: 'imax', tag: 'IMAX', icon: 'panorama_horizontal' },
    { key: 'fourdx', tag: '4DX', icon: 'vibration' },
    { key: 'gold', tag: 'GOLD', icon: 'airline_seat_flat' },
  ];
  readonly skeletons = [0, 1, 2, 3, 4];
  private static readonly HERO_INTERVAL_MS = 7000;

  nowShowing$: Observable<Movie[]>;
  comingSoon$: Observable<Movie[]>;
  loading$: Observable<boolean>;

  /** Personalised picks (top-rated for anonymous visitors). */
  recommended: Movie[] = [];
  /** True until the picks answered: the section shows skeletons meanwhile instead of appearing late and shifting the page. */
  recommendedLoading = true;
  /** Cards rendered per horizontal row on the home page; the rest is one "view all" click away (keeps the DOM small). */
  readonly rowLimit = 12;
  promotions: CinemaServiceAgent.PromotionProgramDTO[] = [];
  tiers: CinemaServiceAgent.MemberShipDTO[] = [];
  theaters: CinemaServiceAgent.TheaterDTO[] = [];
  theatersLoading = true;
  readonly theaterSkeletons = [0, 1, 2, 3];

  constructor() {
    this.nowShowing$ = this._store.select(selectNowShowing);
    this.comingSoon$ = this._store.select(selectComingSoon);
    this.loading$ = this._store.select(selectMoviesLoading);
    this.nowShowing$.pipe(takeUntilDestroyed()).subscribe((movies) => {
      this.heroSlides = (movies ?? []).slice(0, 4);
      this.heroDots = this.heroSlides.length ? this.heroSlides.map((_, i) => i) : [0];
      if (this.heroIndex >= this.heroSlides.length) {
        this.heroIndex = 0;
      }
      this._cdr.markForCheck();
    });
  }

  /** The slide the hero currently shows (null until the now-showing list answered: the default hero renders meanwhile). */
  get heroSlide(): Movie | null {
    return this.heroSlides[this.heroIndex] ?? null;
  }

  /** Jumps to a slide and restarts the countdown so the dot sweep and the advance stay in step. */
  goToSlide(i: number): void {
    const n = this.heroSlides.length;
    if (!n) {
      return;
    }
    this.heroIndex = ((i % n) + n) % n;
    this._startHeroTimer();
    this._cdr.markForCheck();
  }

  onHeroKeydown(e: KeyboardEvent): void {
    if (e.key === 'ArrowRight') {
      this.goToSlide(this.heroIndex + 1);
    } else if (e.key === 'ArrowLeft') {
      this.goToSlide(this.heroIndex - 1);
    }
  }

  setHeroPaused(paused: boolean): void {
    this.heroPaused = paused;
    this._cdr.markForCheck();
  }

  onHeroTouchStart(e: TouchEvent): void {
    this._touchX = e.touches[0]?.clientX ?? null;
  }

  /** A horizontal swipe of 50px or more changes the slide (left = next). */
  onHeroTouchEnd(e: TouchEvent): void {
    if (this._touchX === null) {
      return;
    }
    const dx = (e.changedTouches[0]?.clientX ?? this._touchX) - this._touchX;
    this._touchX = null;
    if (Math.abs(dx) >= 50) {
      this.goToSlide(this.heroIndex + (dx < 0 ? 1 : -1));
    }
  }

  private _startHeroTimer(): void {
    this._stopHeroTimer();
    if (this._reducedMotion) {
      return;
    }
    this._heroTimer = setInterval(() => {
      if (!this.heroPaused && !document.hidden && this.heroSlides.length > 1) {
        this.heroIndex = (this.heroIndex + 1) % this.heroSlides.length;
        this._cdr.markForCheck();
      }
    }, HomeComponent.HERO_INTERVAL_MS);
  }

  private _stopHeroTimer(): void {
    if (this._heroTimer !== undefined) {
      clearInterval(this._heroTimer);
      this._heroTimer = undefined;
    }
  }

  ngOnInit(): void {
    this._startHeroTimer();
    this._destroyRef.onDestroy(() => this._stopHeroTimer());
    this._store.dispatch(loadNowShowing({ page: 1, pageSize: 50 }));
    this._store.dispatch(loadComingSoon({ page: 1, pageSize: 50 }));
    this._cinema.getRecommendedMovies(8).subscribe({
      next: (r) => {
        this.recommended = r ?? [];
        this.recommendedLoading = false;
        this._cdr.markForCheck();
      },
      error: () => {
        this.recommendedLoading = false;
        this._cdr.markForCheck();
      },
    });
    this._cinema
      .getPublishedPromotionPrograms(
        CinemaServiceAgent.PagingSearchDTO.fromJS({ pageIndex: 1, pageSize: 8 }),
      )
      .subscribe({
        next: (r) => {
          this.promotions = r.results ?? [];
          this._cdr.markForCheck();
        },
        error: () => this._cdr.markForCheck(),
      });
    this._cinema
      .getMemberShips(CinemaServiceAgent.PagingSearchDTO.fromJS({ pageIndex: 1, pageSize: 50 }))
      .subscribe({
        next: (r) => {
          this.tiers = (r.results ?? [])
            .slice()
            .sort((a, b) => (a.minPoints ?? 0) - (b.minPoints ?? 0));
          this._cdr.markForCheck();
        },
        error: () => this._cdr.markForCheck(),
      });
    this._cinema
      .getTheaters(CinemaServiceAgent.PagingSearchDTO.fromJS({ pageIndex: 1, pageSize: 50 }))
      .subscribe({
        next: (r) => {
          this.theaters = (r.results ?? []).filter((t) => t.isActive !== false);
          this.theatersLoading = false;
          this._cdr.markForCheck();
        },
        error: () => {
          this.theaters = [];
          this.theatersLoading = false;
          this._cdr.markForCheck();
        },
      });
  }

  /** Total rooms across the loaded theaters (a real figure for the stats strip). */
  get roomCount(): number {
    return this.theaters.reduce((sum, t) => sum + (t.roomCount ?? 0), 0);
  }

  /** Opens the trailer dialog for the hero's featured movie. */
  openTrailer(movie: Movie): void {
    if (!movie?.trailerUrl) {
      return;
    }
    this._dialogs.openTrailerDialog({ title: movie.title ?? '', trailerUrl: movie.trailerUrl ?? '' });
  }

  eligibilityLabel(p: CinemaServiceAgent.PromotionProgramDTO): string {
    return PromotionEligibilityValues.find((x) => x.value === p.eligibility)?.name ?? '';
  }

  /** The highest tier gets the pulsing-glow chip. */
  isTopTier(i: number): boolean {
    return i === this.tiers.length - 1;
  }

  /** Falls back to the bundled placeholder when a poster URL fails to load. */
  onImgError(e: Event): void {
    const img = e.target as HTMLImageElement;
    if (!img.src.endsWith('assets/no-poster.jpg')) {
      img.src = 'assets/no-poster.jpg';
    }
  }

  /** Theater photos fall back to their own placeholder (not the movie-poster one). */
  onTheaterImgError(e: Event): void {
    const img = e.target as HTMLImageElement;
    if (!img.src.endsWith('assets/no-theater.svg')) {
      img.src = 'assets/no-theater.svg';
    }
  }
}
