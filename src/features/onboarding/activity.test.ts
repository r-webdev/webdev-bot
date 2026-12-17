import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

// env.ts exits the process when a required variable is missing, so set them
// before importing modules that read config. loadEnvFile only fills in
// variables that are not already set, so these values win over .env files.
process.env.MODERATORS_ROLE_IDS = 'mod-role-id';

const {
  utcDayOf,
  activeDaysInMonth,
  meetsMonthlyActivity,
  activityRetentionCutoff,
  ACTIVITY_RETENTION_MONTHS,
} = await import('./activity.js');

// Build a list of YYYY-MM-DD strings for every day in the given month.
const daysInMonth = (year: number, month: number): string[] => {
  const days: string[] = [];
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  for (let day = 1; day <= lastDay; day++) {
    days.push(
      `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
    );
  }
  return days;
};

void describe('utcDayOf', () => {
  void it('returns YYYY-MM-DD in UTC', () => {
    assert.equal(utcDayOf(new Date('2025-06-15T14:30:00Z')), '2025-06-15');
  });

  void it('splits across midnight UTC into two different days', () => {
    assert.equal(utcDayOf(new Date('2025-06-15T23:59:00Z')), '2025-06-15');
    assert.equal(utcDayOf(new Date('2025-06-16T00:01:00Z')), '2025-06-16');
  });

  void it('handles month boundary in UTC', () => {
    assert.equal(utcDayOf(new Date('2025-01-31T23:59:59Z')), '2025-01-31');
    assert.equal(utcDayOf(new Date('2025-02-01T00:00:01Z')), '2025-02-01');
  });

  void it('handles year boundary in UTC', () => {
    assert.equal(utcDayOf(new Date('2024-12-31T23:59:59Z')), '2024-12-31');
    assert.equal(utcDayOf(new Date('2025-01-01T00:00:01Z')), '2025-01-01');
  });
});

void describe('activeDaysInMonth', () => {
  void it('counts days within the given month', () => {
    const days = ['2025-01-01', '2025-01-15', '2025-01-31', '2025-02-01'];
    assert.equal(activeDaysInMonth(days, 2025, 1), 3);
    assert.equal(activeDaysInMonth(days, 2025, 2), 1);
  });

  void it('returns 0 when no days fall in the month', () => {
    assert.equal(activeDaysInMonth(['2025-03-01'], 2025, 1), 0);
  });
});

void describe('meetsMonthlyActivity', () => {
  void it('accepts 12 days in each of the last 3 months', () => {
    // now = April 2025 → checks Jan, Feb, Mar 2025
    const now = new Date('2025-04-15T12:00:00Z');
    const days = [
      ...daysInMonth(2025, 1).slice(0, 12),
      ...daysInMonth(2025, 2).slice(0, 12),
      ...daysInMonth(2025, 3).slice(0, 12),
    ];
    assert.equal(meetsMonthlyActivity(days, now, 12), true);
  });

  void it('rejects 36 days packed into two months', () => {
    // 18 days in Jan, 18 in Feb, 0 in Mar → rejected
    const now = new Date('2025-04-15T12:00:00Z');
    const days = [
      ...daysInMonth(2025, 1).slice(0, 18),
      ...daysInMonth(2025, 2).slice(0, 18),
    ];
    assert.equal(meetsMonthlyActivity(days, now, 12), false);
  });

  void it('never counts the current month', () => {
    // 12 in Jan, Feb, Mar but also 31 in April (current) — should still pass
    // because current month is excluded. Then test: 0 in Mar, 31 in April → fail.
    const now = new Date('2025-04-15T12:00:00Z');
    const days = [
      ...daysInMonth(2025, 1).slice(0, 12),
      ...daysInMonth(2025, 2).slice(0, 12),
      ...daysInMonth(2025, 4),
    ];
    assert.equal(meetsMonthlyActivity(days, now, 12), false);
  });

  void it('handles the year boundary: January looks at Oct–Dec of previous year', () => {
    // now = January 2025 → checks Oct, Nov, Dec 2024
    const now = new Date('2025-01-15T12:00:00Z');
    const days = [
      ...daysInMonth(2024, 10).slice(0, 12),
      ...daysInMonth(2024, 11).slice(0, 12),
      ...daysInMonth(2024, 12).slice(0, 12),
    ];
    assert.equal(meetsMonthlyActivity(days, now, 12), true);
  });

  void it('rejects when one of the 3 months at the year boundary is short', () => {
    // now = January 2025, but only 11 days in December 2024
    const now = new Date('2025-01-15T12:00:00Z');
    const days = [
      ...daysInMonth(2024, 10).slice(0, 12),
      ...daysInMonth(2024, 11).slice(0, 12),
      ...daysInMonth(2024, 12).slice(0, 11),
    ];
    assert.equal(meetsMonthlyActivity(days, now, 12), false);
  });

  void it('returns false when there are no activity days at all', () => {
    const now = new Date('2025-04-15T12:00:00Z');
    assert.equal(meetsMonthlyActivity([], now, 12), false);
  });
});

void describe('activityRetentionCutoff', () => {
  void it('is 4 months before now', () => {
    assert.equal(ACTIVITY_RETENTION_MONTHS, 4);
    // 2026-12-15 minus 4 months = 2026-08-15
    assert.equal(
      activityRetentionCutoff(new Date('2026-12-15T12:00:00Z')),
      '2026-08-15'
    );
  });

  void it('crosses the year boundary correctly', () => {
    // 2025-02-10 minus 4 months = 2024-10-10
    assert.equal(
      activityRetentionCutoff(new Date('2025-02-10T00:00:00Z')),
      '2024-10-10'
    );
  });

  void it('handles month-end dates', () => {
    // 2026-03-31 minus 4 months = 2025-11-30 (Date.UTC clamps the day)
    assert.equal(
      activityRetentionCutoff(new Date('2026-03-31T12:00:00Z')),
      '2025-11-30'
    );
  });
});
