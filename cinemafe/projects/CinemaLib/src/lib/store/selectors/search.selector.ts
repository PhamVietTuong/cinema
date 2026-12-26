import { SearchState } from '../reducers/search.reducer';

export const selectSearchState = (state: { searchState: SearchState }) => state.searchState;
