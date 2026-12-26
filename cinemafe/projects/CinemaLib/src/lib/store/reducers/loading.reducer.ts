import { createReducer, on } from '@ngrx/store';
import { LoadingActions } from '../actions';

/** Whether a blocking request is in flight; the spinner overlay reads it. */
export type LoadingState = boolean;

export const loadingReducer = createReducer(
  false,

  on(LoadingActions.showLoading, () => {
    return true;
  }),

  on(LoadingActions.hideLoading, () => {
    return false;
  })
);