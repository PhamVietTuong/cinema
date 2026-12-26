/** Business calendar of the theater (matches the API's BusinessCalendar). */
const BUSINESS_TZ = 'Asia/Ho_Chi_Minh';
const DAY_MS = 86_400_000;

/** A movie released within this many days counts as "new". */
export const NEW_RELEASE_DAYS = 7;
/** Minimum audience score (0-10) and number of ratings before a movie is called "hot". */
export const HOT_MIN_RATING = 8;
export const HOT_MIN_RATING_COUNT = 5;

/** Calendar day (y/m/d) of an instant on the business calendar, as a UTC-midnight day number. */
function businessDayNumber(instant: Date): number {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: BUSINESS_TZ, year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(instant);
  const part = (type: string) => Number(parts.find(p => p.type === type)?.value);
  return Date.UTC(part('year'), part('month') - 1, part('day')) / DAY_MS;
}

/** A release date is a business date: its own (local) calendar fields are the day, not its UTC instant. */
function releaseDayNumber(releaseDate: Date | string | undefined): number | null {
  if (releaseDate === undefined) {
    return null;
  }
  const d = new Date(releaseDate);
  if (isNaN(d.getTime())) {
    return null;
  }
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY_MS;
}

/** Whole business days from today until the release date (0 = today, negative = already released). */
export function daysUntilRelease(releaseDate: Date | string | undefined, now: Date = new Date()): number | null {
  if (!releaseDate) {
    return null;
  }
  const release = releaseDayNumber(releaseDate);
  return release === null ? null : release - businessDayNumber(now);
}

export type MovieRibbon = 'new' | 'hot' | null;

/** "NEW" for a now-showing movie released within NEW_RELEASE_DAYS, else "HOT" for a well-rated one; real data only. */
export function movieRibbon(movie: { isNowShowing?: boolean; releaseDate?: Date | string; ratingCount?: number; averageRating?: number } | null | undefined, now: Date = new Date()): MovieRibbon {
  if (!movie?.isNowShowing) {
    return null;
  }
  const days = daysUntilRelease(movie.releaseDate, now);
  if (days !== null && days <= 0 && days >= -NEW_RELEASE_DAYS) {
    return 'new';
  }
  if ((movie.ratingCount ?? 0) >= HOT_MIN_RATING_COUNT && (movie.averageRating ?? 0) >= HOT_MIN_RATING) {
    return 'hot';
  }
  return null;
}

/** Escapes a text value for an iCalendar property. */
function icsText(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

/** An all-day iCalendar (.ics) event for a movie's release date; null when the date is unusable. */
export function buildReleaseIcs(title: string, releaseDate: Date | string | undefined, url: string, now: Date = new Date()): string | null {
  const day = releaseDayNumber(releaseDate);
  if (day === null) {
    return null;
  }
  const fmt = (n: number) => new Date(n * DAY_MS).toISOString().slice(0, 10).replace(/-/g, '');
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Cinema//Release reminder//VI',
    'BEGIN:VEVENT',
    `UID:release-${fmt(day)}-${encodeURIComponent(title)}@cinema`,
    `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${fmt(day)}`,
    `DTEND;VALUE=DATE:${fmt(day + 1)}`,
    `SUMMARY:${icsText(title)}`,
    `URL:${url}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n') + '\r\n';
}
