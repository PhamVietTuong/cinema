// Helpers for the staff / admin / hub scripts. Builds on booking-lib.js (same env contract, same cleanup rules).
//   THEATER_ID   the theater that owns SHOWTIME_ID (counter sale and reports are theater-scoped)
import http from 'k6/http';
import { fail } from 'k6';
import { API, jsonParams, login } from './booking-lib.js';

export const THEATER_ID = __ENV.THEATER_ID;

export function requireEnv(name) {
  if (!__ENV[name]) {
    fail(`Missing env ${name}. See performance/README.md.`);
  }
  return __ENV[name];
}

export function adminToken() {
  return login(requireEnv('ADMIN_EMAIL'), requireEnv('ADMIN_PASSWORD'));
}

export function postJson(path, body, token, name) {
  return http.post(`${API}${path}`, JSON.stringify(body ?? {}), jsonParams(token, name ? { tags: { name } } : {}));
}

export function getJson(path, token, name) {
  return http.get(`${API}${path}`, jsonParams(token, name ? { tags: { name } } : {}));
}

/** `{ from, to }` as YYYY-MM-DD, `days` back from today (reports allow at most 92 days). */
export function dayRange(days) {
  const day = (offset) => new Date(Date.now() - offset * 86400000).toISOString().slice(0, 10);
  return { from: day(days), to: day(0) };
}

/** The first movie of the public catalog, so scripts never hard-code an id. */
export function firstMovieId() {
  const movies = postJson('/api/Cinema/GetMovies', { pageIndex: 1, pageSize: 1 }).json('results');
  if (!movies || !movies.length) {
    fail('The catalog has no movies.');
  }
  return movies[0].id;
}
