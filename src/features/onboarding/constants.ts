export const Level = {
  NewJoiner: 0,
  AgreedToRules: 1,
  Regular: 2,
  HighlyActive: 3,
} as const;
export type Level = (typeof Level)[keyof typeof Level];

export const LevelEvent = {
  Agree: 'agree',
  ActivityRequirementMet: 'activity-requirement-met',
  ActivityRequirementNotMet: 'activity-requirement-not-met',
  ForcedReset: 'forced-reset',
} as const;
export type LevelEvent = (typeof LevelEvent)[keyof typeof LevelEvent];
