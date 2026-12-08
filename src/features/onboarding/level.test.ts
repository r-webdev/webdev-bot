import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isLevel, Level, LevelEvent } from './constants.js';
import { nextLevel } from './level.js';

void describe('isLevel', () => {
  void it('accepts every defined level', () => {
    for (const level of Object.values(Level)) {
      assert.equal(isLevel(level), true);
    }
  });

  void it('rejects values outside 0-3', () => {
    assert.equal(isLevel(-1), false);
    assert.equal(isLevel(4), false);
    assert.equal(isLevel(1.5), false);
  });
});

void describe('nextLevel', () => {
  void describe('agree', () => {
    void it('moves level 0 to level 1', () => {
      assert.equal(
        nextLevel(Level.NewJoiner, LevelEvent.Agree),
        Level.AgreedToRules
      );
    });

    void it('changes nothing at levels 1, 2 and 3', () => {
      assert.equal(
        nextLevel(Level.AgreedToRules, LevelEvent.Agree),
        Level.AgreedToRules
      );
      assert.equal(nextLevel(Level.Regular, LevelEvent.Agree), Level.Regular);
      assert.equal(
        nextLevel(Level.HighlyActive, LevelEvent.Agree),
        Level.HighlyActive
      );
    });
  });

  void describe('activity requirement met', () => {
    void it('moves level 1 to level 2', () => {
      assert.equal(
        nextLevel(Level.AgreedToRules, LevelEvent.ActivityRequirementMet),
        Level.Regular
      );
    });

    void it('moves level 2 to level 3', () => {
      assert.equal(
        nextLevel(Level.Regular, LevelEvent.ActivityRequirementMet),
        Level.HighlyActive
      );
    });

    void it('never skips a level: level 0 stays 0', () => {
      assert.equal(
        nextLevel(Level.NewJoiner, LevelEvent.ActivityRequirementMet),
        Level.NewJoiner
      );
    });

    void it('changes nothing at level 3', () => {
      assert.equal(
        nextLevel(Level.HighlyActive, LevelEvent.ActivityRequirementMet),
        Level.HighlyActive
      );
    });
  });

  void describe('activity requirement not met', () => {
    void it('moves level 3 back to level 2', () => {
      assert.equal(
        nextLevel(Level.HighlyActive, LevelEvent.ActivityRequirementNotMet),
        Level.Regular
      );
    });

    void it('changes nothing at levels 0, 1 and 2', () => {
      assert.equal(
        nextLevel(Level.NewJoiner, LevelEvent.ActivityRequirementNotMet),
        Level.NewJoiner
      );
      assert.equal(
        nextLevel(Level.AgreedToRules, LevelEvent.ActivityRequirementNotMet),
        Level.AgreedToRules
      );
      assert.equal(
        nextLevel(Level.Regular, LevelEvent.ActivityRequirementNotMet),
        Level.Regular
      );
    });
  });

  void describe('forced reset', () => {
    void it('moves every level to level 0', () => {
      assert.equal(
        nextLevel(Level.NewJoiner, LevelEvent.ForcedReset),
        Level.NewJoiner
      );
      assert.equal(
        nextLevel(Level.AgreedToRules, LevelEvent.ForcedReset),
        Level.NewJoiner
      );
      assert.equal(
        nextLevel(Level.Regular, LevelEvent.ForcedReset),
        Level.NewJoiner
      );
      assert.equal(
        nextLevel(Level.HighlyActive, LevelEvent.ForcedReset),
        Level.NewJoiner
      );
    });
  });
});
