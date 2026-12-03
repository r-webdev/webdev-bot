// oxlint-disable id-length
import '@/loadEnvFile.js';
import { createLogger } from '@/util/logger.js';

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
    enabled: optionalEnv('ONBOARDING_ENABLED') === 'true',
    roleIds: {
      level0: optionalEnv('ONBOARDING_LEVEL_0_ROLE_ID'),
      level1: optionalEnv('ONBOARDING_LEVEL_1_ROLE_ID'),
      level2: optionalEnv('ONBOARDING_LEVEL_2_ROLE_ID'),
      level3: optionalEnv('ONBOARDING_LEVEL_3_ROLE_ID'),
    },
  },
  databaseUrl: requireEnv('DATABASE_URL'),
};

export type Config = typeof config;

logger.info('✅ Configuration loaded successfully');
logger.info(
  `📋 Client ID: ${config.discord.clientId ? config.discord.clientId : '❌ missing'}`
);
logger.info(
  `🔑 Token: ${config.discord.token ? '***configured***' : '❌ missing'}`
);

if (config.onboarding.enabled) {
  const missingRoleVars = (
    [
      'ONBOARDING_LEVEL_0_ROLE_ID',
      'ONBOARDING_LEVEL_1_ROLE_ID',
      'ONBOARDING_LEVEL_2_ROLE_ID',
      'ONBOARDING_LEVEL_3_ROLE_ID',
    ] as const
  ).filter((envVar) => !process.env[envVar]);
  if (missingRoleVars.length > 0) {
    logger.warn(
      `⚠️ ONBOARDING_ENABLED is 'true' but ${missingRoleVars.join(', ')} ${
        missingRoleVars.length === 1 ? 'is' : 'are'
      } not set — onboarding will fail to apply level roles`
    );
  }
}
