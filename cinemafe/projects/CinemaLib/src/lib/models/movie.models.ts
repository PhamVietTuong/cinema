import { CinemaServiceAgent } from '../services/cinema-http.service';

/** Default page size for public movie lists (All / Now Showing / Coming Soon) before "load more" appears. */
export const MOVIE_PAGE_SIZE = 15;

/**
 * The movie shapes the store carries are exactly what the API returns, so they are the generated
 * NSwag contracts rather than a second, hand-kept copy that drifted from it (the hand-written ones
 * typed ids as numbers while the backend uses GUIDs, which is why every consumer reached for `any`).
 */
export type Movie = CinemaServiceAgent.IMovieDTO;
export type MovieDetail = CinemaServiceAgent.IMovieDetailDTO;
export type ShowTimeSummary = CinemaServiceAgent.IShowTimeSummaryDTO;
export type Comment = CinemaServiceAgent.ICommentDTO;

export interface PagedResult<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  hasPrevious: boolean;
  hasNext: boolean;
}
