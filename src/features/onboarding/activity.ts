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
