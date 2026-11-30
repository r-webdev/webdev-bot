import { time } from 'discord.js';

export const POST_BEFORE_DAYS = 3;
export const FINAL_DAY = 12;
export const EVENT_TIME_ZONE = 'EST';

export type AdventPostPhase = 'countdown' | 'open';

export type AdventPostStep = {
  year: number;
  day: number;
  phase: AdventPostPhase;
};

export type AdventPostAction = 'create' | 'reveal' | 'none';

const getEventStartDate = (year: number): Temporal.PlainDate =>
  Temporal.PlainDate.from({ year, month: 12, day: 1 });

const getEventStartInstant = (year: number): Temporal.Instant =>
  getEventStartDate(year)
    .toZonedDateTime({ timeZone: EVENT_TIME_ZONE })
    .toInstant();

export const getAdventPostStep = (
  today: Temporal.PlainDate
): AdventPostStep | null => {
  const eventStartDate = getEventStartDate(today.year);
  const countdownStartDate = eventStartDate.subtract({
    days: POST_BEFORE_DAYS,
  });

  if (Temporal.PlainDate.compare(today, countdownStartDate) < 0) {
    return null;
  }

  if (Temporal.PlainDate.compare(today, eventStartDate) < 0) {
    return { year: today.year, day: 1, phase: 'countdown' };
  }

  const day = eventStartDate.until(today, { largestUnit: 'days' }).days + 1;

  if (day > FINAL_DAY) {
    return null;
  }

  return { year: today.year, day, phase: 'open' };
};

export const getAdventPostAction = (
  step: AdventPostStep | null,
  hasExistingPost: boolean
): AdventPostAction => {
  if (step === null) {
    return 'none';
  }

  if (!hasExistingPost) {
    return 'create';
  }

  return step.phase === 'open' && step.day === 1 ? 'reveal' : 'none';
};

export const getThreadTitle = (year: number, day: number): string =>
  `Day ${day}, ${year}`;

export const getPostContent = (step: AdventPostStep): string => {
  if (step.phase === 'countdown') {
    const startUnixSeconds = Math.floor(
      getEventStartInstant(step.year).epochMilliseconds / 1000
    );
    return `Advent of Code ${step.year} starts ${time(startUnixSeconds, 'R')}`;
  }

  return `https://adventofcode.com/${step.year}/day/${step.day}`;
};
