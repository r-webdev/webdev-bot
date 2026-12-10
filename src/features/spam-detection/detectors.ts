import type { Message, PartialMessage } from 'discord.js';
import { jaccardSimilarity } from '@/util/text.js';
import { replaceSpoilerHack } from '@/util/text.js';
import { stripCode } from '@/util/text.js';

const MESSAGE_SIMILARITY_THRESHOLD = 0.8;

export const containsLink = (message: Message): boolean => {
  const withoutCode = stripCode(message.content);
  return withoutCode.includes('http://') || withoutCode.includes('https://');
};

export const containsBannedTag = (message: Message): boolean => {
  const withoutCode = stripCode(message.content);
  return withoutCode.includes('@everyone') || withoutCode.includes('@here');
};

export const containsDiscordInvite = (message: Message): boolean => {
  const withoutCode = stripCode(message.content);
  const keywords = [
    'discord.gg/',
    'discord.com/invite/',
    'discordapp.com/invite/',
  ];
  return keywords.some((keyword) => withoutCode.includes(keyword));
};

export const containsSpoilerHack = (message: Message) => {
  const withoutCode = stripCode(message.content);

  return withoutCode !== replaceSpoilerHack(withoutCode, '');
};

export const isDuplicate = (message: Message, oldMessage: Message) => {
  // cheaper comparison first
  const content = message.content.toLowerCase().trim();
  const oldContent = oldMessage.content.toLowerCase().trim();
  if (content === oldContent) {
    return true;
  }
  // followed by jaccard for catching reordered/slightly altered messages with high similarity
  return jaccardSimilarity(content, oldContent) > MESSAGE_SIMILARITY_THRESHOLD;
};

export const isCrossPost = (message: Message, oldMessage: Message) => {
  return (
    message.channelId !== oldMessage.channelId &&
    isDuplicate(message, oldMessage)
  );
};

export const anyMessage = () => true;

export const hasAppendedAttachments = (
  newMessage: Message,
  oldMessage: Message | PartialMessage
): boolean => {
  return (
    !oldMessage.partial &&
    newMessage.attachments.some(
      (attachment) => !oldMessage.attachments.has(attachment.id)
    )
  );
};
