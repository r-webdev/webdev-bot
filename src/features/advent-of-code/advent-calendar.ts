import { time } from 'discord.js';

export const POST_FIRST_DAY_BEFORE_DAYS = 3;
export const POST_BEFORE_DAYS = 1;
export const FINAL_DAY = 12;
export const EVENT_TIME_ZONE = 'EST';

export type AdventPostPhase = 'countdown' | 'open';

export type AdventPostStep = {
  year: number;
  day: number;
  phase: AdventPostPhase;
};

export type AdventPostAction = 'create' | 'reveal' | 'none';

const getDayOpenDate = (year: number, day: number): Temporal.PlainDate =>
  Temporal.PlainDate.from({ year, month: 12, day });

const getDayOpenInstant = (year: number, day: number): Temporal.Instant =>
  getDayOpenDate(year, day)
    .toZonedDateTime({ timeZone: EVENT_TIME_ZONE })
    .toInstant();

const getCountdownDate = (year: number, day: number): Temporal.PlainDate => {
  const daysBeforeOpen =
    day === 1 ? POST_FIRST_DAY_BEFORE_DAYS : POST_BEFORE_DAYS;

  return getDayOpenDate(year, day).subtract({ days: daysBeforeOpen });
};

export const getAdventPostSteps = (
  today: Temporal.PlainDate
): AdventPostStep[] => {
  const finalDayDate = getDayOpenDate(today.year, FINAL_DAY);

  if (Temporal.PlainDate.compare(today, finalDayDate) > 0) {
    return [];
  }

  return Array.from({ length: FINAL_DAY }, (_, index) => index + 1).flatMap(
    (day): AdventPostStep[] => {
      if (
        Temporal.PlainDate.compare(today, getCountdownDate(today.year, day)) < 0
      ) {
        return [];
      }

      const phase: AdventPostPhase =
        Temporal.PlainDate.compare(today, getDayOpenDate(today.year, day)) < 0
          ? 'countdown'
          : 'open';

      return [{ year: today.year, day, phase }];
    }
  );
};

export const getAdventPostAction = (
  step: AdventPostStep,
  hasExistingPost: boolean
): AdventPostAction => {
  if (!hasExistingPost) {
    return 'create';
  }

  return step.phase === 'open' ? 'reveal' : 'none';
};

export const getThreadTitle = (year: number, day: number): string =>
  `Day ${day}, ${year}`;

export const getPostContent = (step: AdventPostStep): string => {
  if (step.phase === 'countdown') {
    const openUnixSeconds = Math.floor(
      getDayOpenInstant(step.year, step.day).epochMilliseconds / 1000
    );
    const label =
      step.day === 1 ? `Advent of Code ${step.year}` : `Day ${step.day}`;
    return `${label} starts ${time(openUnixSeconds, 'R')}`;
  }

  return `https://adventofcode.com/${step.year}/day/${step.day}`;
};
