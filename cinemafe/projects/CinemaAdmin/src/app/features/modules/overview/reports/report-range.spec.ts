import { inclusiveDays } from './report-range';

describe('inclusiveDays', () => {
  it('counts a 31-day range exactly once per day even though `to` is 23:59:59', () => {
    // This is how ReportsComponent.load() builds its dates; it used to yield 32.
    const from = new Date('2026-10-01T00:00:00');
    const to = new Date('2026-10-31T23:59:59');
    expect(inclusiveDays(from, to)).toBe(31);
  });

  it('is 1 for a single day, 7 for a week, 30 for the default last-30-days window', () => {
    expect(inclusiveDays(new Date('2026-11-05T00:00:00'), new Date('2026-11-05T23:59:59'))).toBe(1);
    expect(inclusiveDays(new Date('2026-11-01T00:00:00'), new Date('2026-11-07T23:59:59'))).toBe(7);
    expect(inclusiveDays(new Date('2026-11-01T00:00:00'), new Date('2026-11-30T23:59:59'))).toBe(
      30,
    );
  });

  it('is not thrown off by a daylight-saving change inside the range', () => {
    expect(inclusiveDays(new Date('2026-03-01T00:00:00'), new Date('2026-03-31T23:59:59'))).toBe(
      31,
    );
    expect(inclusiveDays(new Date('2026-10-20T00:00:00'), new Date('2026-11-05T23:59:59'))).toBe(
      17,
    );
  });

  it('never returns less than 1, even for a reversed range', () => {
    expect(inclusiveDays(new Date('2026-11-10T00:00:00'), new Date('2026-11-01T23:59:59'))).toBe(1);
  });
});
