import {
  channelMention,
  type GuildMember,
  PermissionFlagsBits,
  type Role,
} from 'discord.js';
import { HOUR, MINUTE } from '@/constants/time.js';
import { clampText } from '@/util/text.js';

export const DEFAULT_LOOK_BACK_MS = 10 * MINUTE;
export const DEFAULT_TIMEOUT_DURATION_MS = 1 * HOUR;

export const MAX_LOGGED_MESSAGES = 5;
export const MAX_LOGGED_LINE_CONTENT = 300;
export const EMBED_DESCRIPTION_LIMIT = 4096;

export type DeletedMessageSnapshot = {
  channelId: string;
  content: string;
  createdTimestamp: number;
  attachmentCount: number;
};

export type PermissionCheck = {
  ok: boolean;
  message?: string;
};

export const resolveTimeoutDuration = (timeoutHours: number | null): number =>
  timeoutHours !== null ? timeoutHours * HOUR : DEFAULT_TIMEOUT_DURATION_MS;

export const isWithinLookback = (
  referenceTimestamp: number,
  createdTimestamp: number,
  lookBack: number
): boolean => referenceTimestamp - createdTimestamp < lookBack;

export const isTimedOut = (
  communicationDisabledUntilTimestamp: number | null,
  now: number
): boolean =>
  communicationDisabledUntilTimestamp
    ? communicationDisabledUntilTimestamp > now
    : false;

export const checkCanRepel = ({
  commandUser,
  repelRole,
}: {
  commandUser: GuildMember;
  repelRole: Role;
}): PermissionCheck => {
  const hasPermission =
    commandUser.permissions.has(PermissionFlagsBits.ModerateMembers) ||
    commandUser.roles.cache.has(repelRole.id);
  if (!hasPermission) {
    return {
      ok: false,
      message: 'You do not have permission to use this command.',
    };
  }
  return { ok: true };
};

// Expects the target to be a server member; callers treat non-members as
// always repellable.
export const checkCanRepelTarget = ({
  isBot,
  targetId,
  commandUserId,
  guildOwnerId,
  targetRolePosition,
  commandUserRolePosition,
  botRolePosition,
}: {
  isBot: boolean;
  targetId: string;
  commandUserId: string;
  guildOwnerId: string;
  targetRolePosition: number;
  commandUserRolePosition: number;
  botRolePosition: number;
}): PermissionCheck => {
  if (isBot) {
    return { ok: false, message: 'You cannot repel a bot.' };
  }

  if (targetId === commandUserId) {
    return { ok: false, message: 'You cannot repel yourself.' };
  }

  if (targetId === guildOwnerId) {
    return { ok: false, message: 'You cannot repel the server owner.' };
  }

  if (targetRolePosition >= commandUserRolePosition) {
    return {
      ok: false,
      message: 'You cannot repel this user due to role hierarchy.',
    };
  }

  if (targetRolePosition >= botRolePosition) {
    return {
      ok: false,
      message: 'I cannot repel this user due to role hierarchy.',
    };
  }

  return { ok: true };
};

export const formatAttachmentNote = (count: number): string =>
  count > 0 ? ` [${count} attachment${count === 1 ? '' : 's'}]` : '';

export const formatDeletedMessageLine = (
  message: DeletedMessageSnapshot
): string => {
  const singleLineContent = message.content.replace(/\s*\n\s*/g, ' ');
  const body = singleLineContent
    ? clampText(singleLineContent, MAX_LOGGED_LINE_CONTENT)
    : '(no text content)';
  return `${channelMention(message.channelId)}: ${body}${formatAttachmentNote(message.attachmentCount)}`;
};

export const buildDeletedMessagesDescription = (
  deletedMessages: DeletedMessageSnapshot[]
): string => {
  if (deletedMessages.length === 0) {
    return 'No messages deleted.';
  }

  const sorted = [...deletedMessages].sort(
    (first, second) => first.createdTimestamp - second.createdTimestamp
  );
  const latest = sorted.slice(-MAX_LOGGED_MESSAGES);

  const lines = latest.map(formatDeletedMessageLine);

  if (deletedMessages.length > latest.length) {
    lines.push(
      `Showing latest ${latest.length} of ${deletedMessages.length} deleted messages.`
    );
  }

  return clampText(lines.join('\n'), EMBED_DESCRIPTION_LIMIT);
};
