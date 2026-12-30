import type { Guild } from 'discord.js';
import { getPublicChannels } from './channel.js';
import { log } from '@/util/logger.js';

const PER_CHANNEL_CACHE_LIMIT = 100;
const cachedChannelsMap = new Set<string>();

export const fetchAndCachePublicChannelsMessages = async (
  guild: Guild,
  force = false
) => {
  let cachedChannels = 0;
  const failedChannels: string[] = [];

  const channels = getPublicChannels(guild);

  await Promise.allSettled(
    channels.map(async (channel) => {
      if (force || !cachedChannelsMap.has(channel.id)) {
        try {
          const messages = await channel.messages.fetch({
            limit: PER_CHANNEL_CACHE_LIMIT,
          });
          log(
            'info',
            `Fetched and cached ${messages.size} messages from channel ${channel.name} (${channel.id})`,
            { feature: 'cache-messages' }
          );
          cachedChannelsMap.add(channel.id);
          cachedChannels++;
        } catch (error) {
          log(
            'error',
            `Failed to fetch messages from channel ${channel.name} (${channel.id})`,
            { feature: 'cache-messages', error }
          );
          failedChannels.push(channel.id);
          throw error;
        }
      }
    })
  );
  return { cachedChannels, totalChannels: channels.size, failedChannels };
};
