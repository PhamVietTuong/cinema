import { buildReleaseIcs, daysUntilRelease, movieRibbon } from './movie-badges';

describe('movie-badges', () => {
  // 2026-12-05 23:30 UTC is already 2026-12-06 06:30 in Ho Chi Minh.
  const now = new Date('2026-12-05T23:30:00Z');

  it('counts days on the business calendar, not UTC', () => {
    expect(daysUntilRelease(new Date(2026, 11, 6), now)).toBe(0);
    expect(daysUntilRelease(new Date(2026, 11, 9), now)).toBe(3);
    expect(daysUntilRelease(undefined, now)).toBeNull();
  });

  it('ribbons only from real data', () => {
    expect(movieRibbon({ isNowShowing: true, releaseDate: new Date(2026, 11, 1) }, now)).toBe('new');
    expect(movieRibbon({ isNowShowing: true, releaseDate: new Date(2026, 5, 1), averageRating: 8.5, ratingCount: 9 }, now)).toBe('hot');
    expect(movieRibbon({ isNowShowing: true, releaseDate: new Date(2026, 5, 1), averageRating: 9, ratingCount: 1 }, now)).toBeNull();
    expect(movieRibbon({ isNowShowing: false, releaseDate: new Date(2026, 11, 1) }, now)).toBeNull();
  });

  it('builds an all-day ics event on the release day', () => {
    const ics = buildReleaseIcs('A, B', new Date(2026, 11, 20), 'https://x/movies/a', now)!;
    expect(ics).toContain('DTSTART;VALUE=DATE:20261220');
    expect(ics).toContain('DTEND;VALUE=DATE:20261221');
    expect(ics).toContain('SUMMARY:A\\, B');
  });
});
