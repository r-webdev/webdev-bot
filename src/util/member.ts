import {
  type APIInteractionGuildMember,
  type BaseInteraction,
  GuildMember,
  type User,
} from 'discord.js';

export const hasAllRoles = (
  member: GuildMember,
  ...roles: string[]
): boolean => {
  return roles.every((roleId) => member.roles.cache.has(roleId));
};

export const hasAnyRole = (
  member: GuildMember,
  ...roles: string[]
): boolean => {
  return roles.some((roleId) => member.roles.cache.has(roleId));
};

export const isUserInServer = (
  target: User | GuildMember | null | APIInteractionGuildMember
): target is GuildMember => {
  return target instanceof GuildMember;
};

export const getCommandUser = (interaction: BaseInteraction): GuildMember => {
  const commandUser = interaction.member;
  if (commandUser instanceof GuildMember) {
    return commandUser;
  }
  throw new Error(
    'Command user is not a GuildMember. This should never happen since commands can only be used in guilds.'
  );
};
