// Public browsing journey beyond the four list calls in lib.js: movie detail, comments, showtime search, theaters by
// movie, news, promotions, food and drinks, banner. Anonymous and read-only, so no setup and no cleanup.
//   k6 run performance/k6/catalog-browse.js
import { group, sleep } from 'k6';
import { checkStatus, summaryTo } from './booking-lib.js';
import { getJson, postJson } from './ops-lib.js';

export const options = {
  stages: [
    { duration: '30s', target: 25 },
    { duration: '2m', target: 25 },
    { duration: '15s', target: 0 },
  ],
  thresholds: {
    http_req_failed: ['rate<0.01'],
    checks: ['rate>0.99'],
    http_req_duration: ['p(95)<600', 'p(99)<1200'],
  },
};

export function setup() {
  const movies = postJson('/api/Cinema/GetMovies', { pageIndex: 1, pageSize: 20 }).json('results') || [];
  return { movieIds: movies.map((m) => m.id) };
}

export default function (data) {
  const movieId = data.movieIds[Math.floor(Math.random() * data.movieIds.length)];
  const today = new Date().toISOString().slice(0, 10);

  group('home', () => {
    checkStatus(postJson('/api/Cinema/GetRecommendedMovies?count=8', null, null, 'recommended'), 200, 'GetRecommendedMovies');
    checkStatus(getJson('/api/Cinema/GetActiveSplashBanner', null, 'banner'), 200, 'GetActiveSplashBanner');
    checkStatus(postJson('/api/Cinema/GetNewsList', { pageIndex: 1, pageSize: 6 }, null, 'news'), 200, 'GetNewsList');
    checkStatus(postJson('/api/Cinema/GetPublishedPromotionPrograms', { pageIndex: 1, pageSize: 10 }, null, 'promotions'), 200, 'GetPublishedPromotionPrograms');
  });
  sleep(1);

  group('movie page', () => {
    if (!movieId) {
      return;
    }
    checkStatus(getJson(`/api/Cinema/GetMovie?id=${movieId}`, null, 'movie'), 200, 'GetMovie');
    checkStatus(postJson(`/api/Cinema/GetMovieComments?movieId=${movieId}`, { pageIndex: 1, pageSize: 20 }, null, 'comments'), 200, 'GetMovieComments');
    checkStatus(postJson('/api/Cinema/GetTheatersByMovie', { pageIndex: 1, pageSize: 20, filters: { movieId, date: today } }, null, 'theaters_by_movie'), 200, 'GetTheatersByMovie');
    checkStatus(postJson('/api/Cinema/SearchShowTimes', { pageIndex: 1, pageSize: 20, filters: { movieId, date: today } }, null, 'search_showtimes'), 200, 'SearchShowTimes');
  });
  sleep(1);

  group('food and drinks', () => {
    checkStatus(postJson('/api/Cinema/GetFoodAndDrinks', { pageIndex: 1, pageSize: 50 }, null, 'food'), 200, 'GetFoodAndDrinks');
  });
  sleep(1);
}

export const handleSummary = summaryTo('catalog-browse');
