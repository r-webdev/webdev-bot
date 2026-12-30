import type { Guild } from 'discord.js';
import { config } from '@/env.js';
import { log } from '@/util/logger.js';

/**
 * Checks if a guild is the allowed server
 */
export function isAllowedServer(guildId: string): boolean {
  return guildId === config.discord.serverId;
}

/**
 * Leaves a guild if it's not the allowed server
 * @returns true if the bot left the guild, false if it stayed
 */
export async function leaveIfNotAllowedServer(guild: Guild): Promise<boolean> {
  if (!isAllowedServer(guild.id)) {
    log(
      'info',
      `⚠️ Bot added to unauthorized server: ${guild.name} (${guild.id})`,
      { feature: 'server-guard' }
    );
    log('info', `🚪 Leaving server...`, { feature: 'server-guard' });
    await guild.leave();
    log('info', `✅ Left unauthorized server: ${guild.name}`, {
      feature: 'server-guard',
    });
    return true;
  }
  return false;
}
