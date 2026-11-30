import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  getAdventPostAction,
  getAdventPostStep,
  getPostContent,
  getThreadTitle,
} from './advent-calendar.js';

const toPlainDate = (isoDate: string): Temporal.PlainDate =>
  Temporal.PlainDate.from(isoDate);

void describe('getAdventPostStep', () => {
  void it('returns null before the countdown window opens', () => {
    assert.equal(getAdventPostStep(toPlainDate('2026-11-27')), null);
    assert.equal(getAdventPostStep(toPlainDate('2026-01-05')), null);
  });

  void it('returns a day 1 countdown step from 3 days before the event until its start', () => {
    assert.deepEqual(getAdventPostStep(toPlainDate('2026-11-28')), {
      year: 2026,
      day: 1,
      phase: 'countdown',
    });
    assert.deepEqual(getAdventPostStep(toPlainDate('2026-11-30')), {
      year: 2026,
      day: 1,
      phase: 'countdown',
    });
  });

  void it('returns the event day when the event is open', () => {
    assert.deepEqual(getAdventPostStep(toPlainDate('2026-12-01')), {
      year: 2026,
      day: 1,
      phase: 'open',
    });
    assert.deepEqual(getAdventPostStep(toPlainDate('2026-12-05')), {
      year: 2026,
      day: 5,
      phase: 'open',
    });
    assert.deepEqual(getAdventPostStep(toPlainDate('2026-12-12')), {
      year: 2026,
      day: 12,
      phase: 'open',
    });
  });

  void it('returns null after the final day', () => {
    assert.equal(getAdventPostStep(toPlainDate('2026-12-13')), null);
    assert.equal(getAdventPostStep(toPlainDate('2026-12-31')), null);
  });
});

void describe('getAdventPostAction', () => {
  void it('does nothing without a step', () => {
    assert.equal(getAdventPostAction(null, false), 'none');
  });

  void it('creates a post when none exists for the step', () => {
    const countdownStep = { year: 2026, day: 1, phase: 'countdown' as const };
    const openDayStep = { year: 2026, day: 4, phase: 'open' as const };

    assert.equal(getAdventPostAction(countdownStep, false), 'create');
    assert.equal(getAdventPostAction(openDayStep, false), 'create');
  });

  void it('reveals the link on day 1 when the countdown post exists', () => {
    const openDayOneStep = { year: 2026, day: 1, phase: 'open' as const };

    assert.equal(getAdventPostAction(openDayOneStep, true), 'reveal');
  });

  void it('does nothing while the countdown is still running and the post exists', () => {
    const countdownStep = { year: 2026, day: 1, phase: 'countdown' as const };

    assert.equal(getAdventPostAction(countdownStep, true), 'none');
  });

  void it('does nothing for later days when the post exists', () => {
    const openDayStep = { year: 2026, day: 2, phase: 'open' as const };

    assert.equal(getAdventPostAction(openDayStep, true), 'none');
  });
});

void describe('getPostContent', () => {
  void it('renders a relative Discord timestamp for the event start during the countdown', () => {
    assert.equal(
      getPostContent({ year: 2026, day: 1, phase: 'countdown' }),
      'Advent of Code 2026 starts <t:1796101200:R>'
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
