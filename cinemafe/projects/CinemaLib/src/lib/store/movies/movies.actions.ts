import { createAction, props } from '@ngrx/store';
import { Comment, Movie, MovieDetail, PagedResult } from '../../models/movie.models';

export const loadNowShowing = createAction('[Movies] Load Now Showing', props<{ page: number; pageSize: number }>());
export const loadNowShowingSuccess = createAction('[Movies] Load Now Showing Success', props<{ movies: Movie[]; total: number; page: number }>());
export const loadNowShowingFailure = createAction('[Movies] Load Now Showing Failure', props<{ error: string }>());

export const loadComingSoon = createAction('[Movies] Load Coming Soon', props<{ page: number; pageSize: number }>());
export const loadComingSoonSuccess = createAction('[Movies] Load Coming Soon Success', props<{ movies: Movie[]; total: number; page: number }>());
export const loadComingSoonFailure = createAction('[Movies] Load Coming Soon Failure', props<{ error: string }>());

/** Server-side movie filters; every member is optional. `date` is yyyy-MM-dd, `status` is 'now' | 'coming'. */
export interface MovieFilters {
  search?: string;
  movieTypeId?: string;
  language?: string;
  theaterId?: string;
  date?: string;
  status?: 'now' | 'coming';
}

export const loadMovies = createAction('[Movies] Load Movies', props<{ filters?: MovieFilters; page: number; pageSize: number }>());
export const loadMoviesSuccess = createAction('[Movies] Load Movies Success', props<{ result: PagedResult<Movie> }>());
export const loadMoviesFailure = createAction('[Movies] Load Movies Failure', props<{ error: string }>());

export const loadMovieDetail = createAction('[Movies] Load Movie Detail', props<{ id: string }>());
export const loadMovieDetailBySlug = createAction('[Movies] Load Movie Detail By Slug', props<{ slug: string }>());
export const loadMovieDetailSuccess = createAction('[Movies] Load Movie Detail Success', props<{ movie: MovieDetail }>());
export const loadMovieDetailFailure = createAction('[Movies] Load Movie Detail Failure', props<{ error: string }>());

// Reviews & comments (re-load the detail on success to refresh the list)
export const rateMovie = createAction('[Movies] Rate Movie', props<{ movieId: string; score: number; review?: string }>());
export const rateMovieSuccess = createAction('[Movies] Rate Movie Success', props<{ movieId: string; score: number }>());
export const rateMovieFailure = createAction('[Movies] Rate Movie Failure', props<{ error: string }>());

export const addComment = createAction('[Movies] Add Comment', props<{ movieId: string; content: string; parentId?: string }>());
export const addCommentSuccess = createAction('[Movies] Add Comment Success', props<{ movieId: string; comment: Comment }>());
export const addCommentFailure = createAction('[Movies] Add Comment Failure', props<{ error: string }>());

export const updateOwnComment = createAction('[Movies] Update Own Comment', props<{ movieId: string; commentId: string; content: string }>());
export const updateOwnCommentSuccess = createAction('[Movies] Update Own Comment Success', props<{ movieId: string; commentId: string; comment: Comment }>());
export const updateOwnCommentFailure = createAction('[Movies] Update Own Comment Failure', props<{ error: string }>());

export const deleteOwnComment = createAction('[Movies] Delete Own Comment', props<{ movieId: string; commentId: string }>());
export const deleteOwnCommentSuccess = createAction('[Movies] Delete Own Comment Success', props<{ movieId: string; commentId: string }>());
export const deleteOwnCommentFailure = createAction('[Movies] Delete Own Comment Failure', props<{ error: string }>());
