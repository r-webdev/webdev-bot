import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  getAdventPostAction,
  getAdventPostSteps,
  getPostContent,
  getThreadTitle,
} from './advent-calendar.js';

const toPlainDate = (isoDate: string): Temporal.PlainDate =>
  Temporal.PlainDate.from(isoDate);

void describe('getAdventPostSteps', () => {
  void it('returns no steps before the first countdown window opens', () => {
    assert.deepEqual(getAdventPostSteps(toPlainDate('2026-11-27')), []);
    assert.deepEqual(getAdventPostSteps(toPlainDate('2026-01-05')), []);
  });

  void it('returns the day 1 countdown from 3 days before the event until its start', () => {
    assert.deepEqual(getAdventPostSteps(toPlainDate('2026-11-28')), [
      { year: 2026, day: 1, phase: 'countdown' },
    ]);
    assert.deepEqual(getAdventPostSteps(toPlainDate('2026-11-30')), [
      { year: 2026, day: 1, phase: 'countdown' },
    ]);
  });

  void it('returns the next day countdown 1 day before it opens', () => {
    assert.deepEqual(getAdventPostSteps(toPlainDate('2026-12-01')), [
      { year: 2026, day: 1, phase: 'open' },
      { year: 2026, day: 2, phase: 'countdown' },
    ]);
    assert.deepEqual(getAdventPostSteps(toPlainDate('2026-12-05')), [
      { year: 2026, day: 1, phase: 'open' },
      { year: 2026, day: 2, phase: 'open' },
      { year: 2026, day: 3, phase: 'open' },
      { year: 2026, day: 4, phase: 'open' },
      { year: 2026, day: 5, phase: 'open' },
      { year: 2026, day: 6, phase: 'countdown' },
    ]);
  });

  void it('returns every day as open once the final day has started', () => {
    const steps = getAdventPostSteps(toPlainDate('2026-12-12'));

    assert.equal(steps.length, 12);
    assert.ok(steps.every((step) => step.phase === 'open'));
    assert.equal(steps.at(-1)?.day, 12);
  });

  void it('returns no steps after the final day', () => {
    assert.deepEqual(getAdventPostSteps(toPlainDate('2026-12-13')), []);
    assert.deepEqual(getAdventPostSteps(toPlainDate('2026-12-31')), []);
  });
});

void describe('getAdventPostAction', () => {
  void it('creates a post when none exists for the step', () => {
    const countdownStep = { year: 2026, day: 1, phase: 'countdown' as const };
    const openDayStep = { year: 2026, day: 4, phase: 'open' as const };

    assert.equal(getAdventPostAction(countdownStep, false), 'create');
    assert.equal(getAdventPostAction(openDayStep, false), 'create');
  });

  void it('reveals the link on an open day when its post exists', () => {
    const openDayOneStep = { year: 2026, day: 1, phase: 'open' as const };
    const openDayFourStep = { year: 2026, day: 4, phase: 'open' as const };

    assert.equal(getAdventPostAction(openDayOneStep, true), 'reveal');
    assert.equal(getAdventPostAction(openDayFourStep, true), 'reveal');
  });

  void it('does nothing while a countdown is still running and the post exists', () => {
    const countdownStep = { year: 2026, day: 2, phase: 'countdown' as const };

    assert.equal(getAdventPostAction(countdownStep, true), 'none');
  });
});

void describe('getPostContent', () => {
  void it('renders a relative Discord timestamp for the event start during the countdown', () => {
    assert.equal(
      getPostContent({ year: 2026, day: 1, phase: 'countdown' }),
      'Advent of Code 2026 starts <t:1796101200:R>'
    );
  });

  void it('renders a relative Discord timestamp for a later day countdown', () => {
    assert.equal(
      getPostContent({ year: 2026, day: 2, phase: 'countdown' }),
      'Day 2 starts <t:1796187600:R>'
    );
  });

  void it('links to the puzzle once the day is open', () => {
    assert.equal(
      getPostContent({ year: 2026, day: 3, phase: 'open' }),
      'https://adventofcode.com/2026/day/3'
    );
  });
});

void describe('getThreadTitle', () => {
  void it('formats the forum thread title', () => {
    assert.equal(getThreadTitle(2026, 7), 'Day 7, 2026');
  });
});
