import type { GuildMember, User } from 'discord.js';

export const isExemptFromLevels = (user: User): boolean => {
  return user.bot;
};

export const isExemptFromDormancy = (
  member: GuildMember,
  moderatorRoleIds: string[]
): boolean => {
  return (
    member.user.bot ||
    moderatorRoleIds.some((roleId) => member.roles.cache.has(roleId))
  );
};
