import { Events, Message, type PartialMessage } from 'discord.js';
import { SERVER_CHANNELS } from '@/constants/channels.js';
import { cachedMessages } from '@/util/cache/recent-message-store.js';
import { config } from '@/env.js';
import { createEvent } from '@/common/events/create-event.js';
import { deleteMessageDuringModeration } from './actions.js';
import { isUserBeingModerated } from './moderation-state.js';
import { hasAppendedAttachments } from './detectors.js';
import { appendedAttachmentsRule } from './rules-config.js';
import { checkRules } from './rules.js';
import { isNormalUserMessage } from '@/util/messages.js';

const handleSpamDetection = async (
  message: Message,
  oldMessage?: Message | PartialMessage
) => {
  if (!isNormalUserMessage(message)) {
    return;
  }

  if (isUserBeingModerated(message.author.id)) {
    await deleteMessageDuringModeration(message);
    return;
  }

  const regularRole = message.guild?.roles.cache.get(config.roleIds.regular);
  if (
    regularRole === undefined ||
    message.member === null ||
    message.member.roles.highest.position >= regularRole.position
  ) {
    return;
  }

  cachedMessages.add(message);

  if (oldMessage && hasAppendedAttachments(oldMessage, message)) {
    await appendedAttachmentsRule.action(
      [message],
      appendedAttachmentsRule,
      SERVER_CHANNELS.spamDetection
    );
    return;
  }

  await checkRules(message);
};

export const spamDetection = [
  createEvent(
    {
      name: Events.MessageCreate,
    },
    handleSpamDetection
  ),
  createEvent(
    {
      name: Events.MessageUpdate,
    },
    async (oldMessage, newMessage) =>
      handleSpamDetection(newMessage, oldMessage)
  ),
];
