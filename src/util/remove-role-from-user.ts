import type { GuildMember } from 'discord.js';

export async function removeRoleFromUser(
  member: GuildMember,
  roleId: string
): Promise<void> {
  const hasRole = member.roles.cache.has(roleId);
  if (hasRole) {
    try {
      await member.roles.remove(roleId);
    } catch (error) {
      throw new Error(
        `Failed to remove role "${roleId}" from user "${member.user.username}": ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }
}
