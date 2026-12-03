import type { GuildMember } from 'discord.js';
import { config } from '@/env.js';
import { addRoleToUser } from '@/util/add-role-to-user.js';
import type { Level } from './constants.js';

const getLevelRoleIds = (): string[] => {
  const configured = [
    config.onboarding.roleIds.level0,
    config.onboarding.roleIds.level1,
    config.onboarding.roleIds.level2,
    config.onboarding.roleIds.level3,
  ];
  const roleIds = configured.filter((roleId): roleId is string => {
    return Boolean(roleId);
  });
  if (roleIds.length !== configured.length) {
    throw new Error(
      'Onboarding level roles are not fully configured (ONBOARDING_LEVEL_0_ROLE_ID … ONBOARDING_LEVEL_3_ROLE_ID)'
    );
  }
  return roleIds;
};

export const applyLevelRoles = async (
  member: GuildMember,
  target: Level
): Promise<void> => {
  const levelRoleIds = getLevelRoleIds();
  const roleIdsToAdd = levelRoleIds.slice(0, target + 1);
  const roleIdsToRemove = levelRoleIds.slice(target + 1);

  for (const roleId of roleIdsToAdd) {
    const role = member.guild.roles.cache.get(roleId);
    if (!role) {
      throw new Error(
        `Level role ${roleId} not found in guild "${member.guild.name}"`
      );
    }
    await addRoleToUser(member, role);
  }

  for (const roleId of roleIdsToRemove) {
    if (!member.roles.cache.has(roleId)) {
      continue;
    }
    try {
      await member.roles.remove(roleId);
    } catch (error) {
      throw new Error(
        `Failed to remove role "${roleId}" from user "${member.user.username}": ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }
};
