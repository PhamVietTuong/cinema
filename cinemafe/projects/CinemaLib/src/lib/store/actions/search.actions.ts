import { createAction, props } from '@ngrx/store';
import { TableSearchCriteria } from '../reducers/search.reducer';

export const saveSearchState = createAction(
  '[Search] saveSearchState',
  props<{searchState: Record<string, TableSearchCriteria>}>()
);

