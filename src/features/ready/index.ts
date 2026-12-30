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
import { log } from '@/util/logger.js';
import { checkRoles } from '@/util/check-roles.js';

export const readyEvent = createEvent(
  {
    name: Events.ClientReady,
    once: true,
  },
  async (client) => {
    log('info', `Ready! Logged in as ${client.user.tag}`, {
      feature: 'ready',
    });

    // Check all guilds and leave any unauthorized ones
    log('info', `🔍 Checking ${client.guilds.cache.size} guild(s)...`, {
      feature: 'ready',
    });
    for (const guild of client.guilds.cache.values()) {
      await leaveIfNotAllowedServer(guild);
    }

    const guild = client.guilds.cache.get(config.discord.serverId);
    if (!guild) {
      log(
        'error',
        `❌ Bot is not in the configured server with ID ${config.discord.serverId}`,
        { feature: 'ready' }
      );
      log('error', 'Please check your .env file or CI/CD configuration', {
        feature: 'ready',
      });
      process.exit(1);
    }

    resolveChannels(guild);
    checkRoles(guild);

    if (config.fetchAndSyncMessages) {
      await fetchAndCachePublicChannelsMessages(guild, true);
    }
    // Sync guides to channel
    try {
      log(
        'info',
        `🔄 Starting guide sync to channel ${config.channelIds.guides}...`,
        { feature: 'guides' }
      );
      await syncGuidesToChannel(client, config.channelIds.guides);
    } catch (error) {
      if (error && typeof error === 'object' && 'code' in error) {
        const discordError = error as { code: number; message?: string };
        if (discordError.code === 50001) {
          log(
            'warn',
            '⚠️ Bot does not have access to the guides channel. Please check bot permissions and channel ID.',
            { feature: 'guides' }
          );
        } else {
          log('error', '❌ Failed to sync guides', {
            feature: 'guides',
            error,
          });
        }
      } else {
        log('error', '❌ Failed to sync guides', {
          feature: 'guides',
          error,
        });
      }
    }

    try {
      initializeAdventScheduler();
    } catch (error) {
      log('error', '❌ Failed to initialize Advent of Code scheduler', {
        feature: 'advent-of-code',
        error,
      });
    }

    try {
      initializeShowcaseDigestScheduler();
    } catch (error) {
      log('error', 'Failed to initialize showcase digest scheduler', {
        feature: 'showcase-digest',
        error,
      });
    }

    try {
      initializeActivityRetentionScheduler();
    } catch (error) {
      log('error', 'Failed to initialize activity retention scheduler', {
        feature: 'ready',
        error,
      });
    }

    // Make sure all channels in the archived category are properly archived on startup
    try {
      await syncArchiveCategoryChannels();
    } catch (error) {
      log(
        'error',
        '❌ Failed to ensure archived channels are properly archived',
        { feature: 'archive-channels', error }
      );
    }

    void UserBotMessagesService.startExpiredMessageCleanup();
  }
);
