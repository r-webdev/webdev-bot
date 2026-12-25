import {
  Attachment,
  AttachmentBuilder,
  type Message,
  MessageType,
  type PartialMessage,
} from 'discord.js';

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

export const downloadAttachments = async (attachments: Attachment[]) => {
  const downloaded = await Promise.all(
    attachments.map(async (attachment) => {
      try {
        const res = await fetch(attachment.proxyURL);
        if (!res.ok) {
          return null;
        }
        const buffer = Buffer.from(await res.arrayBuffer());
        return new AttachmentBuilder(buffer, {
          name: `${attachment.id}_${attachment.name}`,
        });
      } catch {
        return null;
      }
    })
  );
  const files = downloaded.filter((file) => file !== null);
  return files;
};
