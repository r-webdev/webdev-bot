import { config } from '@/env.js';
import { addRoleToUser } from '@/util/add-role-to-user.js';
import { removeRoleFromUser } from '@/util/remove-role-from-user.js';
import type { GuildMember } from 'discord.js';
import { Level } from './constants.js';

const getLevelRoleIds = (): Record<Level, string> => {
  return {
    [Level.NewJoiner]: config.onboarding.roleIds[Level.NewJoiner],
    [Level.AgreedToRules]: config.onboarding.roleIds[Level.AgreedToRules],
    [Level.Regular]: config.onboarding.roleIds[Level.Regular],
    [Level.HighlyActive]: config.onboarding.roleIds[Level.HighlyActive],
  } as Record<Level, string>;
};

export const applyLevelRoles = async (
  member: GuildMember,
  target: Level,
  mode: 'sync' | 'restore' = 'sync'
): Promise<void> => {
  const levelRoleIds = getLevelRoleIds();

  for (const level of Object.values(Level)) {
    const roleId = levelRoleIds[level];
    if (level <= target) {
      const role = member.guild.roles.cache.get(roleId);
      if (!role) {
        throw new Error(
          `Level role ${roleId} not found in guild "${member.guild.name}"`
        );
      }
      await addRoleToUser(member, role);
    } else if (mode === 'sync') {
      await removeRoleFromUser(member, roleId);
    }
  }
};
