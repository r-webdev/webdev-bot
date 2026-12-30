import {
  Attachment,
  AttachmentBuilder,
  type Message,
  MessageType,
  type PartialMessage,
} from 'discord.js';
import { SECOND } from '@/constants/time.js';

export type GuildMessage = Message<true>;

export const isNormalUserMessage = (
  message: Message | PartialMessage
): message is Message<true> => {
  const { author, system, type } = message;

  return (
    message.inGuild() &&
    !system &&
    author !== null &&
    !author.bot &&
    !author.system &&
    (type === MessageType.Default || type === MessageType.Reply)
  );
};

export const isImage = (fileName: string | null) => {
  return fileName !== null && /\.(png|jpe?g|gif|webp)$/i.test(fileName);
};

// Discord's base upload limit for a single message, which applies to bots in unboosted guilds.
const MAX_TOTAL_ATTACHMENT_SIZE = 10 * 1024 * 1024;
const ATTACHMENT_DOWNLOAD_TIMEOUT = 5 * SECOND;

export const selectDownloadableAttachments = (attachments: Attachment[]) => {
  let totalSize = 0;
  return attachments.filter((attachment) => {
    if (
      !isImage(attachment.name) ||
      totalSize + attachment.size > MAX_TOTAL_ATTACHMENT_SIZE
    ) {
      return false;
    }
    totalSize += attachment.size;
    return true;
  });
};

// Discord replaces unsupported characters in uploaded file names, which would
// break `attachment://` references that use the original name.
export const sanitizeFileName = (fileName: string) => {
  return fileName.replace(/[^\w.-]/g, '_');
};

export const downloadAttachments = async (attachments: Attachment[]) => {
  const downloaded = await Promise.all(
    selectDownloadableAttachments(attachments).map(async (attachment) => {
      try {
        const response = await fetch(attachment.proxyURL, {
          signal: AbortSignal.timeout(ATTACHMENT_DOWNLOAD_TIMEOUT),
        });
        if (!response.ok) {
          return null;
        }
        const buffer = Buffer.from(await response.arrayBuffer());
        return new AttachmentBuilder(buffer, {
          name: sanitizeFileName(`${attachment.id}_${attachment.name}`),
        }).setSpoiler(attachment.spoiler);
      } catch {
        return null;
      }
    })
  );
  const files = downloaded.filter((file) => file !== null);
  return files;
};
