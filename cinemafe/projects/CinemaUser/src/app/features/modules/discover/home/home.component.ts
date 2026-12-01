import { ChangeDetectorRef, Component, OnInit, inject, ChangeDetectionStrategy } from '@angular/core';
import { Observable, combineLatest, of, timer } from 'rxjs';
import { map, startWith } from 'rxjs/operators';
import { Store } from '@ngrx/store';
import {
  SharedModule, CinemaServiceAgent, DialogService, PromotionEligibilityValues,
  loadNowShowing, loadComingSoon, stripHtml,
  selectNowShowing, selectComingSoon, selectMoviesLoading,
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
  imports: [SharedModule, MovieCardComponent, SiteFooterComponent, ScrollRowComponent, RevealOnScrollDirective, CountUpDirective, HeroMotionDirective, QuickBookingComponent],
  templateUrl: './home.component.html',
  styleUrl: './home.component.scss',
})
export class HomeComponent implements OnInit {
  private _cinema = inject(CinemaServiceAgent.HttpService);
  private _cdr = inject(ChangeDetectorRef);
  private _dialogs = inject(DialogService);

  readonly movieDetailCommands = movieDetailCommands;
  /** Movie descriptions are authored as rich-text HTML; the hero shows a clamped plain-text teaser. */
  readonly plainText = stripHtml;
  /** One dot per hero slide (up to 4); the active dot's sweep animation lasts HERO_INTERVAL_MS. */
  heroDots: number[] = [0];
  heroIndex = 0;
  readonly skeletons = [0, 1, 2, 3, 4];
  private static readonly HERO_INTERVAL_MS = 5000;

  nowShowing$: Observable<any[]>;
  comingSoon$: Observable<any[]>;
  loading$: Observable<boolean>;
  featuredMovie$: Observable<any>;

  /** Personalised picks (top-rated for anonymous visitors). */
  recommended: any[] = [];
  /** True until the picks answered: the section shows skeletons meanwhile instead of appearing late and shifting the page. */
  recommendedLoading = true;
  /** Cards rendered per horizontal row on the home page; the rest is one "view all" click away (keeps the DOM small). */
  readonly rowLimit = 12;
  promotions: CinemaServiceAgent.PromotionProgramDTO[] = [];
  tiers: CinemaServiceAgent.MemberShipDTO[] = [];
  theaters: CinemaServiceAgent.TheaterDTO[] = [];
  theatersLoading = true;
  readonly theaterSkeletons = [0, 1, 2, 3];

  constructor(private _store: Store) {
    this.nowShowing$ = this._store.select(selectNowShowing);
    this.comingSoon$ = this._store.select(selectComingSoon);
    this.loading$ = this._store.select(selectMoviesLoading);
    // Cycles through the first four now-showing movies; reduced-motion visitors keep the first one.
    const rotate = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      ? of(0)
      // startWith(0): combineLatest emits only once BOTH sources have, and the timer's first tick is HERO_INTERVAL_MS away, so
      // without it the real hero slide appeared 5 s after the page, replacing the default hero and shifting everything below.
      : timer(HomeComponent.HERO_INTERVAL_MS, HomeComponent.HERO_INTERVAL_MS).pipe(map(n => n + 1), startWith(0));
    this.featuredMovie$ = combineLatest([this.nowShowing$, rotate]).pipe(
      map(([movies, tick]) => {
        const slides = (movies ?? []).slice(0, 4);
        this.heroDots = slides.length ? slides.map((_, i) => i) : [0];
        this.heroIndex = slides.length ? tick % slides.length : 0;
        return slides[this.heroIndex] ?? null;
      }),
    );
  }

  ngOnInit(): void {
    this._store.dispatch(loadNowShowing({ page: 1, pageSize: 50 }));
    this._store.dispatch(loadComingSoon({ page: 1, pageSize: 50 }));
    this._cinema.getRecommendedMovies(8).subscribe({
      next: r => { this.recommended = r ?? []; this.recommendedLoading = false; this._cdr.markForCheck(); },
      error: () => { this.recommendedLoading = false; this._cdr.markForCheck(); },
    });
    this._cinema.getPublishedPromotionPrograms(CinemaServiceAgent.PagingSearchDTO.fromJS({ pageIndex: 1, pageSize: 8 }))
      .subscribe({
        next: r => { this.promotions = r.results ?? []; this._cdr.markForCheck(); },
        error: () => this._cdr.markForCheck(),
      });
    this._cinema.getMemberShips(CinemaServiceAgent.PagingSearchDTO.fromJS({ pageIndex: 1, pageSize: 50 }))
      .subscribe({
        next: r => {
          this.tiers = (r.results ?? []).slice().sort((a, b) => (a.minPoints ?? 0) - (b.minPoints ?? 0));
          this._cdr.markForCheck();
        },
        error: () => this._cdr.markForCheck(),
      });
    this._cinema.getTheaters(CinemaServiceAgent.PagingSearchDTO.fromJS({ pageIndex: 1, pageSize: 50 }))
      .subscribe({
        next: r => {
          this.theaters = (r.results ?? []).filter(t => t.isActive !== false);
          this.theatersLoading = false;
          this._cdr.markForCheck();
        },
        error: () => { this.theaters = []; this.theatersLoading = false; this._cdr.markForCheck(); },
      });
  }

  /** Total rooms across the loaded theaters (a real figure for the stats strip). */
  get roomCount(): number {
    return this.theaters.reduce((sum, t) => sum + (t.roomCount ?? 0), 0);
  }

  /** Opens the trailer dialog for the hero's featured movie. */
  openTrailer(movie: any): void {
    if (!movie?.trailerUrl) {
      return;
    }
    this._dialogs.openTrailerDialog({ title: movie.title, trailerUrl: movie.trailerUrl });
  }

  eligibilityLabel(p: CinemaServiceAgent.PromotionProgramDTO): string {
    return PromotionEligibilityValues.find(x => x.value === p.eligibility)?.name ?? '';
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
}
