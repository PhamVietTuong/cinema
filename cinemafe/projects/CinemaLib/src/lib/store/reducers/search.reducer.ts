import { createReducer, on } from '@ngrx/store';
import { SearchActions } from '../actions';

/** Per-route criteria snapshot persisted so a list restores its page/filters/sort on return. */
export interface TableSearchCriteria {
  pageSize: number;
  pageIndex: number;
  filters: Record<string, unknown>;
  sort: { field: string; ascending: boolean } | null;
}

/** Every route's saved criteria, keyed by url; null until a list has saved one. */
export type SearchState = Record<string, TableSearchCriteria> | null;

export const searchReducer = createReducer<SearchState>(
  null,

  on(SearchActions.saveSearchState, (state, action) => {
    return Object.assign({}, action.searchState);
  }),
);