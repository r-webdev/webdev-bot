import { config } from '@/env.js';
import { Guild } from 'discord.js';
import { createLogger } from './logger.js';

const logger = createLogger('check-roles');

const checkRole = (guild: Guild, roleId: string) => {
  return guild.roles.cache.get(roleId) !== undefined;
};

export const checkRoles = (guild: Guild) => {
  logger.info(`Checking roles for guild ${guild.id}`);
  for (const [key, roleId] of Object.entries(config.roleIds).filter(
    (role): role is [string, string | string[]] => role[1] !== undefined
  )) {
    if (Array.isArray(roleId)) {
      for (const id of roleId) {
        if (!checkRole(guild, id)) {
          const error = `Role with ID ${id} for key ${key} not found in guild ${guild.id}`;
          logger.error(error);
          throw new Error(error);
        }
      }
    } else {
      if (!checkRole(guild, roleId)) {
        const error = `Role with ID ${roleId} for key ${key} not found in guild ${guild.id}`;
        logger.error(error);
        throw new Error(error);
      }
    }
  }
  logger.info(`All roles for guild ${guild.id} are present`);
};
