import { Component, ElementRef, HostListener, Input, inject } from '@angular/core';
import { Router } from '@angular/router';
import { SharedModule, DialogService, Movie } from 'CinemaLib';
import { movieDetailCommands, setPosterHint } from '../movie-route';
import { MovieRibbon, daysUntilRelease, movieRibbon } from '../movie-badges';
import { RevealOnScrollDirective } from '../reveal-on-scroll.directive';
import { WatchToggleComponent } from '../watchlist/watch-toggle.component';

/**
 * One movie poster card, shared by Home's carousels/grid and the Movies list —
 * previously copy-pasted markup+styles in both places.
 */
@Component({
  selector: 'app-movie-card',
  standalone: true,
  imports: [SharedModule, RevealOnScrollDirective, WatchToggleComponent],
  templateUrl: './movie-card.component.html',
  styleUrl: './movie-card.component.scss',
})
export class MovieCardComponent {
  private _dialogs = inject(DialogService);
  private _router = inject(Router);
  private _host = inject<ElementRef<HTMLElement>>(ElementRef);

  @Input({ required: true }) movie!: Movie;
  /** 'showing' renders the rating badge + book-on-hover overlay + clicks through to detail;
   *  'coming' renders a "coming soon" badge + release date instead, and is not clickable. */
  @Input() variant: 'showing' | 'coming' = 'showing';
  /** Fixed 234px width for a horizontal carousel row vs. fluid width in a grid. */
  @Input() fixedWidth = false;
  /**
   * Home's slider look: age/genre corner badges, a dedicated Trailer button and a Book Tickets
   * (or Notify Me, for 'coming') button, instead of the rating badge + book-on-hover overlay. The
   * Movies list page leaves this false so its cards are unchanged.
   */
  @Input() actions = false;

  get detailCommands(): string[] {
    return movieDetailCommands(this.movie.slug);
  }

  /** "new" / "hot" ribbon on a now-showing card, derived from release date and rating data. */
  get ribbon(): MovieRibbon {
    return this.variant === 'showing' ? movieRibbon(this.movie) : null;
  }

  /** Coming-soon countdown: days until release on the business calendar (null when unknown or already released). */
  get daysToRelease(): number | null {
    if (this.variant !== 'coming') {
      return null;
    }
    const days = daysUntilRelease(this.movie?.releaseDate);
    return days !== null && days >= 0 ? days : null;
  }

  get hasTrailer(): boolean {
    return !!this.movie?.trailerUrl;
  }

  /**
   * Names this poster for the router's view transition so it morphs into the detail hero
   * (movie-detail names `.hero-backdrop` the same). Runs for clicks that navigate to the detail
   * page: anywhere on a plain card, or the title / Book / Notify links and a trailer-less poster on
   * an `actions` card. Skipped on the detail page itself, where the hero already holds the name
   * and two named elements would cancel the transition.
   */
  @HostListener('click', ['$event'])
  onHostClick(event: Event): void {
    const target = event.target as HTMLElement;
    const navigates = this.actions
      ? !!target.closest('a[href]') ||
        (!!target.closest('.mc-poster') && !this.hasTrailer && !target.closest('app-watch-toggle'))
      : this.variant === 'showing';
    if (navigates) {
      this.markPoster();
    }
  }

  private markPoster(): void {
    if (document.querySelector('.hero-backdrop')) {
      return;
    }
    const img = this._host.nativeElement.querySelector<HTMLImageElement>('.mc-poster img');
    if (!img) {
      return;
    }
    if (MovieCardComponent._namedPoster && MovieCardComponent._namedPoster !== img) {
      MovieCardComponent._namedPoster.style.viewTransitionName = '';
    }
    img.style.viewTransitionName = 'movie-poster';
    MovieCardComponent._namedPoster = img;
    setPosterHint(img.currentSrc || img.src);
  }

  private static _namedPoster: HTMLElement | null = null;

  /** Opens the trailer dialog for this card's movie; no-ops (and leaves any routerLink click alone) without one. */
  openTrailer(event?: Event): void {
    if (!this.hasTrailer) {
      return;
    }
    event?.stopPropagation();
    event?.preventDefault();
    this._dialogs.openTrailerDialog({ title: this.movie.title ?? '', trailerUrl: this.movie.trailerUrl ?? '' });
  }

  /**
   * Enter/Space on the poster. A pointer click on a poster without a trailer is handled by its
   * `routerLink`, which only listens for a click — so the keyboard path has to navigate itself.
   */
  onPosterKey(event: Event): void {
    event.preventDefault();
    this.markPoster();
    if (this.hasTrailer) {
      this.openTrailer(event);
      return;
    }
    this._router.navigate(this.detailCommands);
  }

  /** Falls back to the bundled placeholder when a poster URL fails to load. */
  onImgError(e: Event): void {
    const img = e.target as HTMLImageElement;
    if (!img.src.endsWith('assets/no-poster.jpg')) {
      img.src = 'assets/no-poster.jpg';
    }
  }
}
