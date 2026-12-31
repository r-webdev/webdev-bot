// oxlint-disable id-length
import '@/loadEnvFile.js';
import { Level } from '@/features/onboarding/constants.js';
import { createLogger, setIngestConfig } from '@/util/logger.js';

const logger = createLogger('env');

function optionalEnv(key: string): string | undefined {
  return process.env[key];
}

function requireEnv(key: string): string {
  const value = process.env[key];
  if (!value) {
    logger.error(`❌ Required environment variable ${key} is not set`);
    logger.error('Please check your .env file or CI/CD configuration');
    process.exit(1);
  }
  return value;
}

function mapEnvVars(
  envVars: Record<Level, string>,
  read: (key: string) => string | undefined
): Record<Level, string | undefined> {
  return Object.fromEntries(
    Object.entries(envVars).map(
      ([level, envVar]): [string, string | undefined] => [level, read(envVar)]
    )
  ) as Record<Level, string | undefined>;
}

// Single source for the onboarding level role env vars, keyed by level:
// config.onboarding.roleIds is built from this map, so the two cannot drift.
// When onboarding is enabled the vars are required, so a missing one stops
// startup via requireEnv.
const onboardingLevelRoleEnvVars: Record<Level, string> = {
  [Level.NewJoiner]: 'ONBOARDING_LEVEL_0_ROLE_ID',
  [Level.AgreedToRules]: 'ONBOARDING_LEVEL_1_ROLE_ID',
  [Level.Regular]: 'ONBOARDING_LEVEL_2_ROLE_ID',
  [Level.HighlyActive]: 'ONBOARDING_LEVEL_3_ROLE_ID',
};

const onboardingEnabled = optionalEnv('ONBOARDING_ENABLED') === 'true';

const requireWhenOnboardingEnabled = onboardingEnabled
  ? requireEnv
  : optionalEnv;

// Single source of truth for all configuration
export const config = {
  discord: {
    token: requireEnv('DISCORD_TOKEN'),
    clientId: requireEnv('CLIENT_ID'),
    serverId: requireEnv('SERVER_ID'),
  },
  fetchAndSyncMessages: optionalEnv('FETCH_AND_SYNC_MESSAGES') !== 'false',
  guidesTrackerPath: optionalEnv('GUIDES_TRACKER_PATH'),
  roleIds: {
    moderators: requireEnv('MODERATORS_ROLE_IDS')
      ? requireEnv('MODERATORS_ROLE_IDS').split(',')
      : [],
    repel: requireEnv('REPEL_ROLE_ID'),
    regular: requireEnv('REGULAR_ROLE_ID'),
    a: optionalEnv('ROLE_A_ID'),
    b: optionalEnv('ROLE_B_ID'),
    c: optionalEnv('ROLE_C_ID'),
    tagAccess: requireEnv('TAG_ACCESS_ROLE_ID'),
    digestRole: requireEnv('DIGEST_ROLE_ID'),
  },
  channelIds: {
    repelLogs: requireEnv('REPEL_LOG_CHANNEL_ID'),
    guides: requireEnv('GUIDES_CHANNEL_ID'),
    adventOfCode: requireEnv('ADVENT_OF_CODE_CHANNEL_ID'),
    showcase: requireEnv('SHOWCASE_CHANNEL_ID'),
    showcaseLogs: requireEnv('SHOWCASE_LOG_CHANNEL_ID'),
    showcaseRules: requireEnv('SHOWCASE_RULES_CHANNEL_ID'),
    showcaseDigest: requireEnv('SHOWCASE_DIGEST_CHANNEL_ID'),
    spamDetection: requireEnv('SPAM_DETECTION_CHANNEL_ID'),
    archiveCategory: requireEnv('ARCHIVE_CATEGORY_ID'),
  },
  onboarding: {
    enabled: onboardingEnabled,
    channelIds: {
      rules: requireWhenOnboardingEnabled('ONBOARDING_RULES_CHANNEL_ID'),
      botCommands: requireWhenOnboardingEnabled(
        'ONBOARDING_BOT_COMMANDS_CHANNEL_ID'
      ),
      messageMods: requireWhenOnboardingEnabled(
        'ONBOARDING_MESSAGE_MODS_CHANNEL_ID'
      ),
      general: requireWhenOnboardingEnabled('ONBOARDING_GENERAL_CHANNEL_ID'),
      howToGetHelp: requireWhenOnboardingEnabled(
        'ONBOARDING_HOW_TO_GET_HELP_CHANNEL_ID'
      ),
      help: requireWhenOnboardingEnabled('ONBOARDING_HELP_CHANNEL_ID'),
      ai: requireWhenOnboardingEnabled('ONBOARDING_AI_CHANNEL_ID'),
    },
    roleIds: mapEnvVars(
      onboardingLevelRoleEnvVars,
      requireWhenOnboardingEnabled
    ),
  },
  databaseUrl: requireEnv('DATABASE_URL'),
  logging: {
    token: optionalEnv('LOG_TOKEN'),
    endpoint: optionalEnv('LOG_ENDPOINT'),
  },
};

export type Config = typeof config;

setIngestConfig(config.logging);

logger.info('✅ Configuration loaded successfully');
logger.info(
  `📋 Client ID: ${config.discord.clientId ? config.discord.clientId : '❌ missing'}`
);
logger.info(
  `🔑 Token: ${config.discord.token ? '***configured***' : '❌ missing'}`
);
