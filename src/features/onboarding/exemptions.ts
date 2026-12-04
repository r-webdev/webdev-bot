import type { GuildMember, User } from 'discord.js';
import { isModerator } from '@/util/permissions.js';

export const isExemptFromLevels = (user: User): boolean => {
  return user.bot;
};

export const isExemptFromDormancy = (member: GuildMember): boolean => {
  return member.user.bot || isModerator(member);
};
