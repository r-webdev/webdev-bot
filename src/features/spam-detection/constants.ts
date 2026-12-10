import { rules } from './rules-config.js';

export const MAX_RULE_TIMEFRAME = Math.max(
  ...rules.filter((rule) => 'timeframe' in rule).map((rule) => rule.timeframe)
);
