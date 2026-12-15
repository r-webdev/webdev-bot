import {
  Events,
  type Message,
  type ThreadChannel,
  type VoiceState,
} from 'discord.js';
import { createEvent } from '@/common/events/create-event.js';
import { prisma } from '@/db/prisma.js';
import { config } from '@/env.js';
import { recordActivity } from './activity.js';
import { isExemptFromLevels } from './exemptions.js';

const isDormant = async (userId: string): Promise<boolean> => {
  const row = await prisma.memberProgress.findUnique({
    where: { userId },
    select: { dormant: true },
  });
  return row?.dormant === true;
};

const shouldRecord = async (userId: string, bot: boolean): Promise<boolean> => {
  if (!config.onboarding.enabled) {
    return false;
  }
  if (bot) {
    return false;
  }
  return !(await isDormant(userId));
};

export const messageCreateActivityEvent = createEvent(
  {
    name: Events.MessageCreate,
  },
  async (message: Message) => {
    if (!message.inGuild() || message.author.bot) {
      return;
    }
    if (!(await shouldRecord(message.author.id, message.author.bot))) {
      return;
    }
    await recordActivity(message.author.id, new Date());
  }
);

export const threadCreateActivityEvent = createEvent(
  {
    name: Events.ThreadCreate,
  },
  async (thread: ThreadChannel, newlyCreated: boolean) => {
    if (!newlyCreated) {
      return;
    }
    const ownerId = thread.ownerId;
    if (!ownerId) {
      return;
    }
    const bot = await thread.client.users
      .fetch(ownerId)
      .then((user) => user.bot)
      .catch(() => false);
    if (!(await shouldRecord(ownerId, bot))) {
      return;
    }
    await recordActivity(ownerId, new Date());
  }
);

export const voiceStateUpdateActivityEvent = createEvent(
  {
    name: Events.VoiceStateUpdate,
  },
  async (oldState: VoiceState, newState: VoiceState) => {
    if (oldState.channelId !== null || newState.channelId === null) {
      return;
    }
    const userId = newState.id;
    const member = newState.member;
    if (!member || isExemptFromLevels(member.user)) {
      return;
    }
    if (!(await shouldRecord(userId, member.user.bot))) {
      return;
    }
    await recordActivity(userId, new Date());
  }
);
