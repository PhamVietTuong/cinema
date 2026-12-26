import { ChangeDetectorRef, Component, DestroyRef, OnDestroy, OnInit, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Location } from '@angular/common';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { Observable, combineLatest, forkJoin } from 'rxjs';
import { filter, map, take } from 'rxjs/operators';
import { ActivatedRoute, Router } from '@angular/router';
import { Store } from '@ngrx/store';
import { Actions, ofType } from '@ngrx/effects';
import { TranslateService } from '@ngx-translate/core';
import {
  SharedModule,
  loadMovieDetail,
  loadMovieDetailBySlug,
  rateMovie,
  rateMovieSuccess,
  rateMovieFailure,
  addComment,
  addCommentSuccess,
  addCommentFailure,
  updateOwnComment,
  updateOwnCommentSuccess,
  updateOwnCommentFailure,
  deleteOwnComment,
  deleteOwnCommentSuccess,
  deleteOwnCommentFailure,
  selectSelectedMovie,
  selectMoviesLoading,
  selectIsAuthenticated,
  screeningFormatLabel,
  rottenTomatoesTier,
  ToastService,
  DialogService,
  CinemaServiceAgent,
  toDateKey,
  toTimeKey,
  toYouTubeEmbedUrl,
  Comment,
  Movie,
  MovieDetail,
  ShowTimeSummary,
} from 'CinemaLib';
import { BookingSelectionComponent } from '../../../booking/booking-selection/booking-selection.component';
import { BookingCheckoutState } from '../../../booking/booking-checkout/booking-checkout.state';
import { movieDetailUrl, isLegacyMovieId, getPosterHint } from '../../../../../shared/movie-route';
import { ScrollRowComponent } from '../../../../../shared/scroll-row/scroll-row.component';
import { MovieCardComponent } from '../../../../../shared/movie-card/movie-card.component';
import { buildReleaseIcs, daysUntilRelease } from '../../../../../shared/movie-badges';
import { WatchToggleComponent } from '../../../../../shared/watchlist/watch-toggle.component';

@Component({
  selector: 'app-movie-detail',
  standalone: true,
  imports: [
    SharedModule,
    BookingSelectionComponent,
    ScrollRowComponent,
    MovieCardComponent,
    WatchToggleComponent,
  ],
  templateUrl: './movie-detail.component.html',
  styleUrl: './movie-detail.component.scss',
})
export class MovieDetailComponent implements OnInit, OnDestroy {
  private _store = inject(Store);
  private _route = inject(ActivatedRoute);
  private _router = inject(Router);
  private _location = inject(Location);
  private _destroyRef = inject(DestroyRef);
  private _cdr = inject(ChangeDetectorRef);
  private _translate = inject(TranslateService);
  private _toast = inject(ToastService);
  private _actions$ = inject(Actions);
  private _cinemaSvc = inject(CinemaServiceAgent.HttpService);
  private _dialog = inject(DialogService);
  private _sanitizer = inject(DomSanitizer);

  movie$: Observable<MovieDetail | null>;
  loading$: Observable<boolean>;
  /** Poster of the card the visitor just clicked: paints a placeholder hero while the movie loads. */
  readonly posterHint = getPosterHint();
  /** True while the movie loads and a poster hint exists: the placeholder hero is shown instead of the spinner. */
  placeholderHero$: Observable<boolean>;
  isAuthenticated$: Observable<boolean>;
  /** True while the first load is still running and nothing is on screen yet. */
  initialSpinner$!: Observable<boolean>;
  /** True once loading finished without a movie. */
  notFound$!: Observable<boolean>;
  /** The negation of `isAuthenticated$`. */
  isGuest$!: Observable<boolean>;

  movieId = '';
  /** Canonical `/movies/:slug` URL for the loaded movie. Used for the login `returnUrl` so it always
   * points at the friendly URL, not the raw path. */
  detailUrl = '';
  /** The route param as last written into the address bar: either the slug, or (until resolved) a
   * legacy GUID. Kept separately because `Location.replaceState` does not update the router's
   * snapshot/url. */
  private _routeParam = '';
  /** The current user's rating, once submitted (1–10; 0 = none submitted yet this session). */
  myScore = 0;
  /** Hovered star while picking a rating in the hero widget; 0 when not hovering. */
  hoverScore = 0;
  newComment = '';
  /** The user's private review text, seeded from the server's `myReview` on every detail load. */
  reviewText = '';
  readonly maxCommentLength = 2000;
  readonly maxReviewLength = 1000;
  /** Matches the backend's per-page size of top-level comments. */
  private readonly _commentPageSize = 10;
  /** Extra top-level comments fetched by "load more", appended after `movie.recentComments`. */
  extraComments: Comment[] = [];
  commentsHasMore = false;
  commentsLoadingMore = false;
  private _commentsPage = 1;
  /** Movie whose extra comment pages are loaded; they reset only when this changes. */
  private _commentsMovieId = '';
  /** Bumped on every detail (re)load; a load-more response begun before the latest bump is stale. */
  private _detailSeq = 0;
  /** Comment id whose reply form is open (top-level comments only: replies are one level deep). */
  replyingToId = '';
  replyText = '';
  /** Comment id being edited inline. */
  editingId = '';
  editText = '';
  readonly heroStars = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  readonly rtTier = rottenTomatoesTier;

  /** Today + the next 3 days — the movie-detail response already covers exactly this window
   * (MovieManager.GetDetailAsync), so switching tabs is a client-side filter, no re-fetch. */
  readonly dateTabs: { key: string; date: Date }[] = [];
  /** The `?showTimeId=` the page was opened with, and the latest movie (with showtimes) it is matched against. */
  private _linkedShowTimeId = '';
  private _linkedApplied = false;
  private _latestMovie: MovieDetail | null = null;
  selectedDateKey = '';

  /** The showtime the inline booking panel is currently targeting; empty when no panel is open.
   * Clicking a different chip re-targets BookingSelectionComponent instead of navigating away. */
  selectedShowTimeId = '';
  selectedRoomId = '';
  selectedShowTimeLabel = '';
  /** Order carried back via BookingCheckoutComponent's "back to seats" — handed down to the panel
   * once it reopens on the same showtime, then cleared so a later, unrelated showtime pick never
   * replays it. */
  pendingRestore?: BookingCheckoutState;

  /** Name (lower-cased, trimmed) -> photo URL, resolved from the Person directory for the current
   * movie's director(s) and cast. Looked up once per movie load; a cache-miss name just keeps the
   * initials fallback in the template. */
  private _photoByName = new Map<string, string>();
  /** Guards against re-fetching on every movie$ re-emission (e.g. after rating/commenting). */
  private _photoLookupKey = '';

  constructor() {
    this.movie$ = this._store.select(selectSelectedMovie);
    this.loading$ = this._store.select(selectMoviesLoading);
    this.isAuthenticated$ = this._store.select(selectIsAuthenticated);
    this.placeholderHero$ = combineLatest([this.loading$, this.movie$]).pipe(
      map(([loading, movie]) => !!this.posterHint && loading && !movie),
    );
    // Derived here rather than negated in the template: `!(obs | async)` reads as true before the
    // stream's first emission, which is not what any of these mean.
    this.initialSpinner$ = combineLatest([this.loading$, this.movie$]).pipe(
      map(([loading, movie]) => !this.posterHint && loading && !movie),
    );
    this.notFound$ = combineLatest([this.loading$, this.movie$]).pipe(
      map(([loading, movie]) => !loading && !movie),
    );
    this.isGuest$ = this.isAuthenticated$.pipe(map((signedIn) => !signedIn));
  }

  ngOnInit(): void {
    this._routeParam = this._route.snapshot.paramMap.get('slug') ?? '';

    // Must be set up before subscribing to movie$ below: when this movie is already cached in the
    // store (e.g. navigating straight back from checkout), that subscription emits SYNCHRONOUSLY,
    // so _applyRestore's date-tab selection would otherwise get immediately clobbered by these two
    // lines running after it.
    this.dateTabs.push(...this.buildDateTabs());
    this.selectedDateKey = this.dateTabs[0].key;

    // Lowercase up front (backend GUIDs and slugs are both always lowercase) so a differently-cased
    // legacy link still matches movie.id/movie.slug in the filter below and gets healed.
    this._routeParam = this._routeParam.toLowerCase();

    // Provisional until the real movie loads (corrected to movie.id in the subscription below): for
    // a legacy GUID route this is already the real id; for a slug route it lets callers that fire
    // before load (there are none in production — rating/commenting require the loaded movie anyway)
    // still have a stable, non-empty value.
    this.movieId = this._routeParam;

    if (isLegacyMovieId(this._routeParam)) {
      this._store.dispatch(loadMovieDetail({ id: this._routeParam }));
    } else {
      this.detailUrl = movieDetailUrl(this._routeParam);
      this._store.dispatch(loadMovieDetailBySlug({ slug: this._routeParam }));
    }

    const restore = (history.state as { restore?: BookingCheckoutState } | undefined)?.restore;
    let restoreApplied = false;
    // A showtime picked elsewhere (e.g. the Movies > Showtimes list) arrives as ?showTimeId=… and opens
    // straight into that showtime's seat map, instead of leaving the visitor to find it again.

    this.movie$
      .pipe(
        filter(
          (movie): movie is MovieDetail =>
            !!movie && (movie.id === this._routeParam || movie.slug === this._routeParam),
        ),
        takeUntilDestroyed(this._destroyRef),
      )
      .subscribe((movie) => {
        this.movieId = movie.id ?? '';
        // Server state wins on every (re)load: own rating/review, and a fresh first comments page.
        this.myScore = movie.myRating ?? 0;
        this.reviewText = movie.myReview ?? '';
        this._detailSeq += 1;
        if (this._commentsMovieId !== movie.id) {
          this._commentsMovieId = movie.id ?? '';
          this.extraComments = [];
          this._commentsPage = 1;
        }
        if (this.extraComments.length === 0) {
          this.commentsHasMore = (movie.recentComments?.length ?? 0) >= this._commentPageSize;
        }
        this._syncCanonicalUrl(movie);
        this._observeShowtimes();
        this._loadPhotos(movie);
        this._loadSimilar(movie);
        if (restore && !restoreApplied) {
          restoreApplied = true;
          this._applyRestore(movie, restore);
        } else {
          // The store may first emit a list-sourced copy of the movie without `showTimes`; keep trying
          // on each emission until the detail copy (which has them) lets the showtime be found.
          this._latestMovie = movie;
          this._applyLinkedShowTime();
        }
      });

    // Followed as a stream, not read once: the router reuses this component when only the query string
    // changes (back/forward, another in-app link), and the panel must retarget to the new showtime.
    this._route.queryParamMap.pipe(takeUntilDestroyed(this._destroyRef)).subscribe((params) => {
      this._linkedShowTimeId = params.get('showTimeId') ?? '';
      this._linkedApplied = false;
      if (!restore) {
        this._applyLinkedShowTime();
      }
    });

    this._actions$
      .pipe(
        ofType(rateMovieSuccess),
        filter((a) => a.movieId === this.movieId),
        takeUntilDestroyed(this._destroyRef),
      )
      .subscribe((a) => {
        this.myScore = a.score;
        this._toast.success(this._translate.instant('movies.detail.ratingSaved'));
        this._cdr.markForCheck();
      });

    this._actions$
      .pipe(
        ofType(addCommentSuccess),
        filter((a) => a.movieId === this.movieId),
        takeUntilDestroyed(this._destroyRef),
      )
      .subscribe((a) => {
        this._patchExtraAfterAdd(a.comment);
        this.newComment = '';
        this.replyText = '';
        this.replyingToId = '';
        this._toast.success(this._translate.instant('movies.detail.commentPosted'));
        this._cdr.markForCheck();
      });

    this._actions$
      .pipe(
        ofType(updateOwnCommentSuccess),
        filter((a) => a.movieId === this.movieId),
        takeUntilDestroyed(this._destroyRef),
      )
      .subscribe((a) => {
        this._mapExtra((c) =>
          c.id === a.commentId ? { ...c, content: a.comment?.content ?? c.content } : c,
        );
        this.editingId = '';
        this.editText = '';
        this._toast.success(this._translate.instant('movies.detail.commentUpdated'));
        this._cdr.markForCheck();
      });

    this._actions$
      .pipe(
        ofType(deleteOwnCommentSuccess),
        filter((a) => a.movieId === this.movieId),
        takeUntilDestroyed(this._destroyRef),
      )
      .subscribe((a) => {
        this.extraComments = this.extraComments
          .filter((c) => c.id !== a.commentId)
          .map((c) => ({
            ...c,
            replies: (c.replies ?? []).filter((r) => r.id !== a.commentId),
          }));
        this._toast.success(this._translate.instant('movies.detail.commentDeleted'));
        this._cdr.markForCheck();
      });

    this._actions$
      .pipe(
        ofType(
          rateMovieFailure,
          addCommentFailure,
          updateOwnCommentFailure,
          deleteOwnCommentFailure,
        ),
        takeUntilDestroyed(this._destroyRef),
      )
      .subscribe(() => {
        // The interceptor already showed the translated error toast; just resync eligibility/state.
        this.hoverScore = 0;
        this._store.dispatch(loadMovieDetail({ id: this.movieId }));
        this._cdr.markForCheck();
      });
  }

  /** Keeps the address bar on `/movies/:slug` without re-navigating (which would recreate this
   * component and re-dispatch loadMovieDetail): replaces a legacy GUID, or a differently-cased
   * slug, with the movie's real slug in place. */
  private _syncCanonicalUrl(movie: MovieDetail): void {
    this.detailUrl = movieDetailUrl(movie.slug);
    if (this._routeParam !== movie.slug) {
      this._routeParam = movie.slug ?? '';
      this._location.replaceState(this.detailUrl);
    }
  }

  private buildDateTabs(): { key: string; date: Date }[] {
    const tabs: { key: string; date: Date }[] = [];
    for (let i = 0; i < 4; i++) {
      const date = new Date();
      date.setDate(date.getDate() + i);
      tabs.push({ key: this.toDateKey(date), date });
    }
    return tabs;
  }

  /** Local (not UTC) yyyy-MM-dd — a showtime near midnight must bucket to the day it's shown on
   * the theater's wall clock, not shift a day via a UTC string conversion. */
  private toDateKey(value: string | Date | undefined): string {
    return value ? toDateKey(new Date(value)) : '';
  }

  selectDate(key: string): void {
    this.selectedDateKey = key;
    // The panel is pinned to a showtime chip above it; switching dates hides that chip (a different
    // date's showtimes render instead), so keeping the panel open would orphan it from the list.
    this.closeBookingPanel();
  }

  /**
   * Opens (or re-targets) the inline booking panel for the clicked showtime. Anonymous visitors may
   * browse seats and food too (the seat map and prices are public reads); login is only required at
   * checkout, where BookingSelectionComponent parks the order and resumes it after sign-in.
   */
  selectShowTime(st: ShowTimeSummary): void {
    this._openShowTime(st);
    this._cdr.markForCheck();
    setTimeout(() => this._scrollToBookingPanel(), 0);
  }

  private _openShowTime(st: ShowTimeSummary): void {
    this.selectedShowTimeId = st.id ?? '';
    this.selectedRoomId = st.roomId ?? '';
    const format = screeningFormatLabel(st.roomTypeName, st.projectionForm);
    // No start time means there is no time to show — labelling it with the current one would read
    // as a real screening time.
    const time = st.startTime ? toTimeKey(new Date(st.startTime)) : null;
    this.selectedShowTimeLabel = [st.theaterName, time, format].filter(Boolean).join(' · ');
  }

  /** Reopens the inline panel on the showtime carried back from checkout's "back to seats", on the
   * date tab it falls on, and hands the restored order down so BookingSelectionComponent re-selects
   * (and re-locks) the same seats/tickets/food once that showtime's data loads. A showtime that no
   * longer exists on this movie (e.g. cancelled) is silently ignored — the page just opens normally. */
  private _applyRestore(movie: MovieDetail, restore: BookingCheckoutState): void {
    const st = (movie.showTimes ?? []).find((s) => s.id === restore.showTimeId);
    if (!st) {
      return;
    }
    if (!this._selectDateOf(st)) {
      return;
    }
    this._openShowTime(st);
    this.pendingRestore = restore;
    this._cdr.markForCheck();
    setTimeout(() => {
      // Cleared once the embedded panel has had a chance to snapshot it (see BookingSelectionComponent),
      // so selecting a different showtime later never replays this same restore.
      this.pendingRestore = undefined;
      this._scrollToBookingPanel();
    }, 0);
  }

  /** Opens the inline panel on the showtime named by the `showTimeId` query param, on its date tab.
   * An id that is not (or no longer) one of this movie's showtimes is ignored — the page opens normally.
   * Returns whether the showtime was found and opened. */
  private _openLinkedShowTime(movie: MovieDetail, showTimeId: string): boolean {
    const st = (movie.showTimes ?? []).find((s) => s.id === showTimeId);
    if (!st || !this._selectDateOf(st)) {
      return false;
    }
    this._openShowTime(st);
    this._cdr.markForCheck();
    setTimeout(() => this._scrollToBookingPanel(), 0);
    return true;
  }

  /** Tries to open the linked showtime against the latest movie; once it has been opened it is left alone. */
  private _applyLinkedShowTime(): void {
    if (!this._linkedShowTimeId || this._linkedApplied || !this._latestMovie) {
      return;
    }
    this._linkedApplied = this._openLinkedShowTime(this._latestMovie, this._linkedShowTimeId);
  }

  /**
   * Selects the date tab a showtime falls on so its button is on screen under the open panel. The strip only
   * covers today and the next three days, but a link can name a later date (the Showtimes list filters by any
   * date): that day gets a tab of its own. A day before today has nothing to show, so it returns false.
   */
  private _selectDateOf(st: ShowTimeSummary): boolean {
    if (!st.startTime) {
      return false;
    }
    const startTime = st.startTime;
    const dateKey = this.toDateKey(startTime);
    if (!this.dateTabs.some((t) => t.key === dateKey)) {
      if (dateKey < this.dateTabs[0].key) {
        return false;
      }
      this.dateTabs.push({ key: dateKey, date: new Date(startTime) });
      this.dateTabs.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    }
    this.selectedDateKey = dateKey;
    return true;
  }

  closeBookingPanel(): void {
    this.selectedShowTimeId = '';
    this.selectedRoomId = '';
    this.selectedShowTimeLabel = '';
    this._cdr.markForCheck();
  }

  private _scrollToBookingPanel(): void {
    document
      .getElementById('inline-booking')
      ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  /** Number of showtimes on the given local date — used for each date tab's count badge. */
  /** Weekday name in the UI language (the Angular date pipe has no vi locale registered, so it always printed English). */
  weekday(value: string | Date | undefined, style: 'short' | 'long'): string {
    if (!value) {
      return '';
    }
    const lang = this._translate.currentLang() || 'vi';
    return new Intl.DateTimeFormat(lang === 'vi' ? 'vi-VN' : 'en-US', { weekday: style }).format(
      new Date(value),
    );
  }

  countForDate(showTimes: ShowTimeSummary[] | undefined, key: string): number {
    return (showTimes ?? []).filter((st) => this.toDateKey(st.startTime) === key).length;
  }

  /**
   * Groups a movie's showtimes, for the selected date only, by cinema (theater id — not name, so two
   * distinct theaters that happen to share a display name never collapse into one group), sorted by
   * theater name; within each cinema, sub-grouped by screening format via groupByFormat. Each group
   * also carries the theater's name/address, read off its first showtime (every showtime in a group
   * shares the same theater).
   */
  groupByTheater(
    showTimes: ShowTimeSummary[] | undefined,
    key: string,
  ): {
    theaterId: string;
    theaterName: string;
    theaterAddress: string;
    formats: { label: string; items: ShowTimeSummary[] }[];
  }[] {
    const forDate = (showTimes ?? []).filter((st) => this.toDateKey(st.startTime) === key);
    const map = new Map<string, ShowTimeSummary[]>();
    for (const st of forDate) {
      const id = st.theaterId ?? '';
      if (!map.has(id)) {
        map.set(id, []);
      }
      map.get(id)!.push(st);
    }
    return [...map.entries()]
      .map(([theaterId, items]) => ({
        theaterId,
        theaterName: items[0].theaterName ?? '',
        theaterAddress: items[0].theaterAddress ?? '',
        formats: this.groupByFormat(items),
      }))
      .sort((a, b) => a.theaterName.localeCompare(b.theaterName));
  }

  // groupByTheater/groupByFormat build fresh objects on every change-detection pass. Without a stable
  // identity, *ngFor destroys and recreates every theater card and showtime button on each pass, so a
  // pass between mouse-down and mouse-up replaced the pressed button and the click was never delivered
  // (it only registered when the button was held). Tracking by id keeps the same DOM nodes.
  trackByTheater(_index: number, cinema: { theaterId: string }): string {
    return cinema.theaterId;
  }

  trackByFormat(_index: number, group: { label: string }): string {
    return group.label;
  }

  /** A showtime's start as epoch ms; 0 for the (contract-optional) missing case, so sorting is total. */
  private _startMs(st: ShowTimeSummary): number {
    return st.startTime ? new Date(st.startTime).getTime() : 0;
  }

  trackByShowTime(_index: number, st: ShowTimeSummary): string {
    return st.id ?? '';
  }

  /** Score to paint in the hero widget: the real average once the movie has ratings, else 0 (no
   * ratings yet: no ring, no filled stars). */
  displayScore(movie: MovieDetail): number {
    return (movie.ratingCount ?? 0) > 0 ? (movie.averageRating ?? 0) : 0;
  }

  onHeroStarHover(score: number): void {
    this.hoverScore = score;
    this._cdr.markForCheck();
  }

  onHeroStarLeave(): void {
    this.hoverScore = 0;
    this._cdr.markForCheck();
  }

  /** True once the user has a paid, watched (finished-screening) ticket for this movie — only then
   * can they rate or comment. Backend re-checks this regardless; this just drives the UI. */
  canReview(movie: MovieDetail): boolean {
    return !!movie?.canReview;
  }

  /** Submits immediately on star click — no separate confirm button. RateMovieAsync is an upsert,
   * so re-clicking just updates this user's existing rating rather than adding a duplicate. The
   * rating is only applied locally once the server confirms it (see the rateMovieSuccess handler). */
  rateFromHero(movie: MovieDetail, score: number): void {
    this.isAuthenticated$.pipe(take(1)).subscribe((isAuthenticated) => {
      if (!isAuthenticated) {
        this._router.navigate(['/auth/login'], { queryParams: { returnUrl: this.detailUrl } });
        return;
      }
      if (!this.canReview(movie)) {
        this._toast.info(this._translate.instant('movies.detail.watchFirstToReview'));
        return;
      }
      this._store.dispatch(rateMovie({ movieId: this.movieId, score, review: undefined }));
    });
  }

  commentCount(movie: MovieDetail): number {
    return movie.totalComments ?? 0;
  }

  /** Top-level comments to render: the first page from the detail plus any "load more" pages
   * (de-duplicated by id: a new comment shifts the page boundary). */
  allComments(movie: MovieDetail): Comment[] {
    const first = movie.recentComments ?? [];
    const seen = new Set<string | undefined>(first.map((c) => c.id));
    return [...first, ...this.extraComments.filter((c) => !seen.has(c.id))];
  }

  /** Applies `fn` to every comment and reply held in the "load more" pages. */
  private _mapExtra(fn: (c: Comment) => Comment): void {
    this.extraComments = this.extraComments.map((c) => ({
      ...fn(c),
      replies: (c.replies ?? []).map((r) => fn(r)),
    }));
  }

  /** A reply to a comment that lives in a "load more" page is appended there; the reloaded first page
   * already carries replies to its own comments. */
  private _patchExtraAfterAdd(comment: Comment): void {
    if (!comment?.parentId) {
      return;
    }
    this.extraComments = this.extraComments.map((c) =>
      c.id === comment.parentId ? { ...c, replies: [...(c.replies ?? []), comment] } : c,
    );
  }

  loadMoreComments(): void {
    if (this.commentsLoadingMore) {
      return;
    }
    this.commentsLoadingMore = true;
    this._commentsPage += 1;
    const seq = this._detailSeq;
    this._cinemaSvc
      .getMovieComments(
        CinemaServiceAgent.PagingSearchDTO.fromJS({
          pageIndex: this._commentsPage,
          pageSize: this._commentPageSize,
        }),
        this.movieId,
      )
      .pipe(takeUntilDestroyed(this._destroyRef))
      .subscribe({
        next: (r) => {
          if (seq !== this._detailSeq) {
            // The detail reloaded while this page was in flight; its page boundaries no longer match.
            this._commentsPage -= 1;
            this.commentsLoadingMore = false;
            this._cdr.markForCheck();
            return;
          }
          this.extraComments = [...this.extraComments, ...(r.results ?? [])];
          const loadedTopLevel = this._commentPageSize + this.extraComments.length;
          this.commentsHasMore = loadedTopLevel < (r.totalCount ?? 0);
          this.commentsLoadingMore = false;
          this._cdr.markForCheck();
        },
        error: () => {
          this._commentsPage -= 1;
          this.commentsLoadingMore = false;
          this._cdr.markForCheck();
        },
      });
  }

  /** Saves the star rating together with the review text typed in the review card. */
  saveReview(movie: MovieDetail): void {
    const score = this.myScore || movie.myRating || 0;
    if (!score) {
      this._toast.info(this._translate.instant('movies.detail.pickScoreFirst'));
      return;
    }
    this._store.dispatch(
      rateMovie({ movieId: this.movieId, score, review: this.reviewText.trim() }),
    );
  }

  startReply(c: Comment): void {
    this.replyingToId = c.id ?? '';
    this.replyText = '';
    this.editingId = '';
  }

  cancelReply(): void {
    this.replyingToId = '';
    this.replyText = '';
  }

  submitReply(parent: Comment): void {
    const content = this.replyText.trim();
    if (!content || content.length > this.maxCommentLength) {
      return;
    }
    this._store.dispatch(addComment({ movieId: this.movieId, content, parentId: parent.id }));
  }

  startEdit(c: Comment): void {
    this.editingId = c.id ?? '';
    this.editText = c.content ?? '';
    this.replyingToId = '';
  }

  cancelEdit(): void {
    this.editingId = '';
    this.editText = '';
  }

  saveEdit(c: Comment): void {
    const content = this.editText.trim();
    if (!content || content.length > this.maxCommentLength) {
      return;
    }
    this._store.dispatch(updateOwnComment({ movieId: this.movieId, commentId: c.id ?? '', content }));
  }

  deleteComment(c: Comment): void {
    this._dialog
      .openConfirmDialog({
        title: 'movies.detail.delete',
        message: 'movies.detail.deleteCommentConfirm',
        confirmText: 'movies.detail.delete',
        cancelText: 'movies.detail.cancel',
      })
      .afterClosed()
      .pipe(takeUntilDestroyed(this._destroyRef))
      .subscribe((confirmed) => {
        if (confirmed) {
          this._store.dispatch(deleteOwnComment({ movieId: this.movieId, commentId: c.id ?? '' }));
        }
      });
  }

  submitComment(movie: MovieDetail): void {
    const content = this.newComment.trim();
    if (!content) {
      return;
    }
    this.isAuthenticated$.pipe(take(1)).subscribe((isAuthenticated) => {
      if (!isAuthenticated) {
        this._router.navigate(['/auth/login'], { queryParams: { returnUrl: this.detailUrl } });
        return;
      }
      if (!this.canReview(movie)) {
        this._toast.info(this._translate.instant('movies.detail.watchFirstToReview'));
        return;
      }
      if (content.length > this.maxCommentLength) {
        this._toast.info(this._translate.instant('movies.detail.commentTooLong'));
        return;
      }
      this._store.dispatch(addComment({ movieId: this.movieId, content }));
    });
  }

  private _splitNames(value: string | undefined): string[] {
    return value
      ? value
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : [];
  }

  getCastMembers(cast: string | undefined): string[] {
    return this._splitNames(cast).slice(0, 6);
  }

  getDirectors(director: string | undefined): string[] {
    return this._splitNames(director);
  }

  getInitials(name: string | undefined): string {
    return (name ?? '')
      .split(' ')
      .filter(Boolean)
      .map((w) => w[0])
      .join('')
      .toUpperCase()
      .slice(0, 2);
  }

  /** Photo URL for a Cast & Crew tile name, resolved from the Person directory; undefined falls
   * back to the initials tile in the template. */
  photoFor(name: string): string | undefined {
    return this._photoByName.get(name.trim().toLocaleLowerCase());
  }

  /** True when the movie has explicit MovieCredit rows — the Cast & Crew section then renders those
   * (with real linked photos and character names) instead of splitting Director/Cast strings. */
  hasCredits(movie: MovieDetail): boolean {
    return (movie?.credits?.length ?? 0) > 0;
  }

  creditDirectors(movie: MovieDetail): CinemaServiceAgent.IMovieCreditDTO[] {
    return (movie?.credits ?? [])
      .filter((c) => c.creditType === CinemaServiceAgent.CreditType.Director)
      .sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0));
  }

  creditActors(movie: MovieDetail): CinemaServiceAgent.IMovieCreditDTO[] {
    return (movie?.credits ?? [])
      .filter((c) => c.creditType === CinemaServiceAgent.CreditType.Actor)
      .sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0));
  }

  /** Other now-showing / coming-soon movies sharing a genre with the current one, best match first. */
  similarMovies: Movie[] = [];
  private _similarForId = '';
  private static readonly SIMILAR_LIMIT = 12;
  private static readonly SIMILAR_POOL = 50;

  /** Built client-side from the two existing list endpoints (no dedicated API); once per movie. */
  private _loadSimilar(movie: MovieDetail): void {
    if (this._similarForId === movie.id) {
      return;
    }
    this._similarForId = movie.id ?? '';
    this.similarMovies = [];
    const genres: string[] = movie.genres ?? [];
    if (genres.length === 0) {
      return;
    }
    const page = () =>
      CinemaServiceAgent.PagingSearchDTO.fromJS({
        pageIndex: 1,
        pageSize: MovieDetailComponent.SIMILAR_POOL,
      });
    forkJoin([
      this._cinemaSvc.getNowShowingMovies(page()),
      this._cinemaSvc.getComingSoonMovies(page()),
    ])
      .pipe(takeUntilDestroyed(this._destroyRef))
      .subscribe({
        next: ([now, coming]) => {
          const seen = new Set<string | undefined>([movie.id]);
          const scored: { m: Movie; score: number }[] = [];
          for (const m of [...(now.results ?? []), ...(coming.results ?? [])]) {
            if (!m.id || seen.has(m.id)) {
              continue;
            }
            seen.add(m.id);
            const score = (m.genres ?? []).filter((g) => genres.includes(g)).length;
            if (score > 0) {
              scored.push({ m, score });
            }
          }
          scored.sort((a, b) => b.score - a.score);
          this.similarMovies = scored.slice(0, MovieDetailComponent.SIMILAR_LIMIT).map((s) => s.m);
          this._cdr.markForCheck();
        },
        // Purely additive section: a failed lookup just hides it.
        error: () => {},
      });
  }

  /** Card variant: coming-soon-only movies show their release date instead of the rating. */
  similarVariant(m: Movie): 'showing' | 'coming' {
    return m.isComingSoon && !m.isNowShowing ? 'coming' : 'showing';
  }

  /** Batch-resolves photos for this movie's director(s) + cast in a single request, once per
   * distinct name set — later movie$ re-emissions (rating/comment reloads) don't re-fetch. Skipped
   * entirely when the movie has explicit MovieCredit rows, since those already carry their photo. */
  private _loadPhotos(movie: MovieDetail): void {
    if (this.hasCredits(movie)) {
      this._photoByName = new Map<string, string>();
      this._photoLookupKey = 'credits:' + (movie.id ?? '');
      return;
    }

    const names = [...this.getDirectors(movie.director), ...this.getCastMembers(movie.cast)];
    const key = names.join('|').toLocaleLowerCase();
    if (key === this._photoLookupKey) {
      return;
    }
    this._photoLookupKey = key;

    if (names.length === 0) {
      this._photoByName = new Map<string, string>();
      return;
    }

    this._cinemaSvc
      .getPeopleByNames(names)
      .pipe(takeUntilDestroyed(this._destroyRef))
      .subscribe({
        next: (people) => {
          const map = new Map<string, string>();
          for (const p of people) {
            if (p.name && p.photoUrl) {
              map.set(p.name.trim().toLocaleLowerCase(), p.photoUrl);
            }
          }
          this._photoByName = map;
          this._cdr.markForCheck();
        },
        // Lookup failure just keeps the initials fallback — no toast, not worth interrupting the page.
        error: () => {},
      });
  }

  /** Plays the movie's trailer in the shared trailer dialog (same as the Home hero and movie cards). */
  openTrailer(movie: MovieDetail): void {
    if (!movie?.trailerUrl) {
      return;
    }
    this._dialog.openTrailerDialog({ title: movie.title ?? '', trailerUrl: movie.trailerUrl });
  }

  // ── Inline trailer, share, calendar, sticky mobile "Book now" bar ───────────────────────────────

  /** True once the visitor pressed play on the inline trailer (the iframe is only created then, so it never autoplays on load). */
  trailerPlaying = false;
  private _trailerEmbed: { url: string; safe: SafeResourceUrl | null } | null = null;
  /** The mobile "Book now" bar shows while the showtimes section is out of view. */
  showBookBar = true;
  private _showtimesObserver?: IntersectionObserver;
  private _observedEl: Element | null = null;

  /** Sanitized embed URL for the movie's trailer; null for a non-YouTube link (the template then offers a plain link). */
  trailerEmbed(movie: { trailerUrl?: string | null } | null | undefined): SafeResourceUrl | null {
    const raw: string | null | undefined = movie?.trailerUrl;
    if (!raw) {
      return null;
    }
    if (this._trailerEmbed?.url !== raw) {
      const resolved = toYouTubeEmbedUrl(raw);
      this._trailerEmbed = {
        url: raw,
        safe: resolved ? this._sanitizer.bypassSecurityTrustResourceUrl(resolved) : null,
      };
    }
    return this._trailerEmbed.safe;
  }

  playTrailer(): void {
    this.trailerPlaying = true;
    this._cdr.markForCheck();
  }

  scrollToTrailer(): void {
    document.getElementById('trailer')?.scrollIntoView({ behavior: 'smooth' });
  }

  /** Native share sheet where available (phones); otherwise copies the canonical link and confirms with a toast. */
  async share(movie: Movie): Promise<void> {
    const url = `${location.origin}${this.detailUrl || movieDetailUrl(movie.slug)}`;
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: movie.title, url });
        return;
      } catch (e) {
        if ((e as DOMException)?.name === 'AbortError') {
          return;
        }
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      this._toast.success(this._translate.instant('movieExtras.linkCopied'));
    } catch {
      this._toast.info(this._translate.instant('movieExtras.shareFailed'));
    }
  }

  /** A movie that is not out yet (release date after today on the business calendar). */
  isUpcoming(movie: { releaseDate?: Date | string } | null | undefined): boolean {
    const days = daysUntilRelease(movie?.releaseDate);
    return days !== null && days > 0;
  }

  /** Downloads an all-day .ics reminder for the release date, generated in the browser. */
  addToCalendar(movie: Movie): void {
    const url = `${location.origin}${this.detailUrl || movieDetailUrl(movie.slug)}`;
    const ics = buildReleaseIcs(movie.title ?? '', movie.releaseDate, url);
    if (!ics) {
      return;
    }
    const href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = href;
    a.download = `${movie.slug || 'movie'}.ics`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
    this._toast.success(this._translate.instant('movieExtras.calendarAdded'));
  }

  /** Hides the sticky bar while the showtimes section is on screen. Re-attaches if the section element is recreated. */
  private _observeShowtimes(attempt = 0): void {
    setTimeout(
      () => {
        const el = document.getElementById('showtimes');
        if (!el) {
          // The detail DOM is rendered after this callback in a zoneless app, so the section may not exist yet: retry briefly.
          if (attempt < 20) {
            this._observeShowtimes(attempt + 1);
          }
          return;
        }
        if (el === this._observedEl || typeof IntersectionObserver === 'undefined') {
          return;
        }
        this._showtimesObserver?.disconnect();
        this._observedEl = el;
        this._showtimesObserver = new IntersectionObserver((entries) => {
          this.showBookBar = !entries[entries.length - 1].isIntersecting;
          this._cdr.markForCheck();
          this._publishBookBarHeight();
        });
        this._showtimesObserver.observe(el);
      },
      attempt === 0 ? 0 : 50,
    );
  }

  /** Publishes the sticky bar's real height as `--cx-order-bar-h` (the variable the booking page's order bar already uses) so the
   *  chatbot FAB and back-to-top lift above it instead of sitting on its right end. Removed when the bar is hidden or absent. */
  private _publishBookBarHeight(): void {
    // Two frames: the bar is added/removed by the change detection that markForCheck() just scheduled.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const bar = document.querySelector<HTMLElement>('.book-bar');
        const h = bar ? bar.offsetHeight : 0;
        if (h > 0) {
          document.documentElement.style.setProperty('--cx-order-bar-h', `${h}px`);
        } else {
          document.documentElement.style.removeProperty('--cx-order-bar-h');
        }
      }),
    );
  }

  ngOnDestroy(): void {
    this._showtimesObserver?.disconnect();
    document.documentElement.style.removeProperty('--cx-order-bar-h');
  }

  /** Seat-availability tier for a showtime button, from the real `availableSeats` count (the DTO has no capacity). */
  seatTier(st: { availableSeats?: number | null } | null | undefined): 'soldout' | 'low' | 'ok' {
    const n = st?.availableSeats ?? 0;
    if (n <= 0) {
      return 'soldout';
    }
    return n <= MovieDetailComponent.LOW_SEATS ? 'low' : 'ok';
  }
  private static readonly LOW_SEATS = 10;

  scrollToShowtimes(): void {
    document.getElementById('showtimes')?.scrollIntoView({ behavior: 'smooth' });
  }

  /**
   * Groups a movie's showtimes for the "Lich Chieu" section by the label a customer books against:
   * the room class plus the dimension ("IMAX 2D", "IMAX 3D", "2D"). Those are two independent axes,
   * so one hall can appear under more than one group across the day.
   */
  groupByFormat(showTimes: ShowTimeSummary[] | undefined): { label: string; items: ShowTimeSummary[] }[] {
    const map = new Map<string, ShowTimeSummary[]>();
    for (const st of showTimes ?? []) {
      const label = screeningFormatLabel(st.roomTypeName, st.projectionForm);
      if (!map.has(label)) {
        map.set(label, []);
      }
      map.get(label)!.push(st);
    }
    return [...map.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([label, items]) => ({
        label,
        items: items.sort((x, y) => this._startMs(x) - this._startMs(y)),
      }));
  }
}
