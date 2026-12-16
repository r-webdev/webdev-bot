import { prisma } from '@/db/prisma.js';

export const utcDayOf = (date: Date): string => {
  return date.toISOString().slice(0, 10);
};

export const activeDaysInMonth = (
  days: string[],
  year: number,
  month: number
): number => {
  const prefix = `${year}-${String(month).padStart(2, '0')}-`;
  return days.filter((day) => day.startsWith(prefix)).length;
};

export const meetsMonthlyActivity = (
  days: string[],
  now: Date,
  minDays: number
): boolean => {
  const currentYear = now.getUTCFullYear();
  const currentMonth = now.getUTCMonth();

  for (let offset = 1; offset <= 3; offset++) {
    const target = new Date(Date.UTC(currentYear, currentMonth - offset, 1));
    const count = activeDaysInMonth(
      days,
      target.getUTCFullYear(),
      target.getUTCMonth() + 1
    );
    if (count < minDays) {
      return false;
    }
  }
  return true;
};

export const recordActivity = async (
  userId: string,
  date: Date
): Promise<void> => {
  const day = utcDayOf(date);
  await prisma.activityDay.upsert({
    where: { userId_date: { userId, date: day } },
    update: {},
    create: { userId, date: day },
  });
  await prisma.memberProgress.updateMany({
    where: { userId },
    data: { lastActivityAt: date },
  });
};

// Retention is 4 months: the monthly evaluation looks at the last 3 calendar
// months, so 4 months of data (current + 3 previous) is the minimum needed.
export const ACTIVITY_RETENTION_MONTHS = 4;

export const activityRetentionCutoff = (now: Date): string => {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const day = now.getUTCDate();
  // Anchor on the 1st to avoid day-overflow when the target month is shorter.
  const target = new Date(Date.UTC(year, month - ACTIVITY_RETENTION_MONTHS, 1));
  const lastDayOfTarget = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)
  ).getUTCDate();
  const cutoff = new Date(
    Date.UTC(
      target.getUTCFullYear(),
      target.getUTCMonth(),
      Math.min(day, lastDayOfTarget)
    )
  );
  return utcDayOf(cutoff);
};

export const deleteExpiredActivityDays = async (now: Date): Promise<number> => {
  const cutoff = activityRetentionCutoff(now);
  const result = await prisma.activityDay.deleteMany({
    where: { date: { lt: cutoff } },
  });
  return result.count;
};
