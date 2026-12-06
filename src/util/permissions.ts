import { config } from '@/env.js';
import {
  BaseInteraction,
  PermissionFlagsBits,
  type GuildMember,
} from 'discord.js';
import { getCommandUser, hasAnyRole } from './member.js';

export const isServerOwner = (member: GuildMember): boolean => {
  return member.guild.ownerId === member.id;
};

/**
 * `true` if the member is a moderator and not the server owner.
 */
export const isModerator = (member: GuildMember): boolean => {
  return (
    !isServerOwner(member) &&
    (hasAnyRole(member, ...config.roleIds.moderators) ||
      member.permissions.has(PermissionFlagsBits.ModerateMembers))
  );
};

export const hasTagAccess = (member: GuildMember): boolean => {
  return member.roles.cache.has(config.roleIds.tagAccess);
};

/**
 * `true` if the member is either the server owner or a moderator.
 */
export const isStaff = (member: GuildMember): boolean => {
  return isServerOwner(member) || isModerator(member);
};

export const canEditShowcase = (
  interaction: BaseInteraction,
  authorId: string
) => {
  const member = getCommandUser(interaction);
  return member.id === authorId || isStaff(member);
};
