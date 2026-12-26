import { LoadingState } from '../reducers/loading.reducer';

export const selectLoading = (state: { loading: LoadingState }) => state.loading;
