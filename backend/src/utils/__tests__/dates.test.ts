import { addDaysToKey, dayDiffKeys, istDayKey, startOfIstDayUtc, startOfWeekKey } from '../dates';

describe('IST date helpers', () => {
  it('anchors day keys to Indian Standard Time', () => {
    // 2026-12-15T18:29Z is 23:59 IST on 15 Dec; one minute later is 16 Dec IST.
    expect(istDayKey(new Date('2026-12-15T18:29:00Z'))).toBe('2026-12-15');
    expect(istDayKey(new Date('2026-12-15T18:30:00Z'))).toBe('2026-12-16');
  });

  it('starts an IST day at 18:30 UTC of the previous calendar day', () => {
    expect(startOfIstDayUtc('2026-12-16').toISOString()).toBe('2026-12-15T18:30:00.000Z');
  });

  it('adds and diffs day keys across month boundaries', () => {
    expect(addDaysToKey('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDaysToKey('2026-03-01', -1)).toBe('2026-02-28');
    expect(dayDiffKeys('2026-12-31', '2027-01-01')).toBe(1);
  });

  it('computes Monday-based week starts', () => {
    // 2026-12-15 is a Tuesday.
    expect(startOfWeekKey('2026-12-15')).toBe('2026-12-14');
    // 2026-12-20 is a Sunday.
    expect(startOfWeekKey('2026-12-20')).toBe('2026-12-14');
    // 2026-12-21 is a Monday.
    expect(startOfWeekKey('2026-12-21')).toBe('2026-12-21');
  });
});
