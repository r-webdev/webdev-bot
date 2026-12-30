import { Events } from 'discord.js';
import { createEvent } from '@/common/events/create-event.js';
import { resolveChannels } from '@/constants/channels.js';
import { config } from '@/env.js';
import { initializeAdventScheduler } from '@/features/advent-of-code/advent-scheduler.js';
import { initializeActivityRetentionScheduler } from '@/features/onboarding/activity-events.js';
import { initializeShowcaseDigestScheduler } from '@/features/showcase-digest/triggers.js';
import { fetchAndCachePublicChannelsMessages } from '@/util/channel-prefetch.js';
import { syncGuidesToChannel } from '@/util/post-guides.js';
import { leaveIfNotAllowedServer } from '@/util/server-guard.js';
import { syncArchiveCategoryChannels } from '../archive-channels/util.js';
import { UserBotMessagesService } from '@/services/user-bot-messages/user-bot-messages-service.js';
import { createLogger } from '@/util/logger.js';
import { checkRoles } from '@/util/check-roles.js';

const logger = createLogger('ready');
const guidesLogger = createLogger('guides');
const adventOfCodeLogger = createLogger('advent-of-code');
const showcaseDigestLogger = createLogger('showcase-digest');
const archiveChannelsLogger = createLogger('archive-channels');

export const readyEvent = createEvent(
  {
    name: Events.ClientReady,
    once: true,
  },
  async (client) => {
    logger.info(`Ready! Logged in as ${client.user.tag}`);

    // Check all guilds and leave any unauthorized ones
    logger.info(`🔍 Checking ${client.guilds.cache.size} guild(s)...`);
    for (const guild of client.guilds.cache.values()) {
      await leaveIfNotAllowedServer(guild);
    }

    const guild = client.guilds.cache.get(config.discord.serverId);
    if (!guild) {
      logger.error(
        `❌ Bot is not in the configured server with ID ${config.discord.serverId}`
      );
      logger.error('Please check your .env file or CI/CD configuration');
      process.exit(1);
    }

    resolveChannels(guild);
    checkRoles(guild);

    if (config.fetchAndSyncMessages) {
      await fetchAndCachePublicChannelsMessages(guild, true);
    }
    // Sync guides to channel
    try {
      guidesLogger.info(
        `🔄 Starting guide sync to channel ${config.channelIds.guides}...`
      );
      await syncGuidesToChannel(client, config.channelIds.guides);
    } catch (error) {
      if (error && typeof error === 'object' && 'code' in error) {
        const discordError = error as { code: number; message?: string };
        if (discordError.code === 50001) {
          guidesLogger.warn(
            '⚠️ Bot does not have access to the guides channel. Please check bot permissions and channel ID.'
          );
        } else {
          guidesLogger.error('❌ Failed to sync guides', {
            error,
          });
        }
      } else {
        guidesLogger.error('❌ Failed to sync guides', {
          error,
        });
      }
    }

    try {
      initializeAdventScheduler();
    } catch (error) {
      adventOfCodeLogger.error(
        '❌ Failed to initialize Advent of Code scheduler',
        {
          error,
        }
      );
    }

    try {
      initializeShowcaseDigestScheduler();
    } catch (error) {
      showcaseDigestLogger.error(
        'Failed to initialize showcase digest scheduler',
        {
          error,
        }
      );
    }

    try {
      initializeActivityRetentionScheduler();
    } catch (error) {
      logger.error('Failed to initialize activity retention scheduler', {
        error,
      });
    }

    // Make sure all channels in the archived category are properly archived on startup
    try {
      await syncArchiveCategoryChannels();
    } catch (error) {
      archiveChannelsLogger.error(
        '❌ Failed to ensure archived channels are properly archived',
        { error }
      );
    }

    void UserBotMessagesService.startExpiredMessageCleanup();
  }
);
