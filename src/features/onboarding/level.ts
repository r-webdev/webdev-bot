import { Level, LevelEvent } from './constants.js';

export const nextLevel = (current: Level, event: LevelEvent): Level => {
  switch (event) {
    case LevelEvent.Agree:
      return current === Level.NewJoiner ? Level.AgreedToRules : current;
    case LevelEvent.ActivityRequirementMet:
      if (current === Level.AgreedToRules) {
        return Level.Regular;
      }
      if (current === Level.Regular) {
        return Level.HighlyActive;
      }
      return current;
    case LevelEvent.ActivityRequirementNotMet:
      return current === Level.HighlyActive ? Level.Regular : current;
    case LevelEvent.ForcedReset:
      return Level.NewJoiner;
  }
};
