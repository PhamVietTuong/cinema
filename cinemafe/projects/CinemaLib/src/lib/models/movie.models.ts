import { CinemaServiceAgent } from '../services/cinema-http.service';

/** Default page size for public movie lists (All / Now Showing / Coming Soon) before "load more" appears. */
export const MOVIE_PAGE_SIZE = 15;

/**
 * The movie shapes the store carries are exactly what the API returns, so they are the generated
 * NSwag contracts rather than a second, hand-kept copy that drifted from it (the hand-written ones
 * typed ids as numbers while the backend uses GUIDs, which is why every consumer reached for `any`).
 */
export type Movie = CinemaServiceAgent.IMovieDTO;
export type MovieCredit = CinemaServiceAgent.IMovieCreditDTO;
export type ExternalRatings = CinemaServiceAgent.IExternalRatingsDTO;

/**
 * Structural twin of `IMovieDetailDTO`, for the same reason as {@link Comment}: the generated
 * interface types its collections as the *classes* the HTTP client builds, which no plain object
 * (a test fixture, a locally built copy) can satisfy. A real `MovieDetailDTO` still fits.
 */
export interface MovieDetail
  extends Omit<
    CinemaServiceAgent.IMovieDetailDTO,
    'showTimes' | 'recentComments' | 'credits' | 'externalRatings'
  > {
  showTimes?: ShowTimeSummary[];
  recentComments?: Comment[];
  credits?: MovieCredit[];
  externalRatings?: ExternalRatings;
}
export type ShowTimeSummary = CinemaServiceAgent.IShowTimeSummaryDTO;
/**
 * Structural twin of `ICommentDTO`: the generated interface types `replies` as the *class*
 * `CommentDTO`, which a plain object built by the UI (editing a comment, appending a reply) can
 * never satisfy. Recursing on this interface keeps both shapes assignable.
 */
export interface Comment extends Omit<CinemaServiceAgent.ICommentDTO, 'replies'> {
  replies?: Comment[];
}

export interface PagedResult<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  hasPrevious: boolean;
  hasNext: boolean;
}
