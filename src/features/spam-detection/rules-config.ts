import type { Channel, Message, PartialMessage } from 'discord.js';
import { HOUR, MINUTE, SECOND } from '../../constants/time.js';
import {
  handleIllegalMessageEditAction,
  handleBannedTagsAction,
  handleCrossPostingAction,
  handleDiscordInvitesAction,
  handleHighFrequencyAction,
  handleSpoilerHackAction,
} from './actions.js';
import {
  anyMessage,
  containsBannedTag,
  containsDiscordInvite,
  containsSpoilerHack,
  hasAppendedAttachments,
  isCrossPost,
} from './detectors.js';

export type ContentBasedRule = {
  isBrokenBy: (newMessage: Message) => boolean;
  action: (
    messages: Message[],
    rule: Rule,
    logChannel?: Channel
  ) => Promise<void>;
  type: 'contentBased';
};

export type CrossChannelRule = {
  isBrokenBy: (newMessage: Message, oldMessage: Message) => boolean;
  logType?: 'crossPost';
  timeframe: number;
  channelCount: number;
  action: (
    messages: Message[],
    rule: Rule,
    logChannel?: Channel
  ) => Promise<void>;
  type: 'crossChannel';
};

export type FrequencyBasedRule = {
  timeframe: number;
  frequency: number;
  isBrokenBy: (newMessage: Message, oldMessage: Message) => boolean;
  action: (
    messages: Message[],
    rule: Rule,
    logChannel?: Channel
  ) => Promise<void>;
  type: 'frequencyBased';
};

export type MessageEditRule = {
  isBrokenBy: (
    newMessage: Message,
    oldMessage: Message | PartialMessage
  ) => boolean;
  action: (
    messages: Message[],
    rule: Rule,
    logChannel?: Channel
  ) => Promise<void>;
  maxMessageAge: number;
  type: 'messageEdit';
};

export type Rule =
  | ContentBasedRule
  | CrossChannelRule
  | FrequencyBasedRule
  | MessageEditRule;

export const rules: Rule[] = [
  {
    type: 'messageEdit',
    isBrokenBy: hasAppendedAttachments,
    action: handleIllegalMessageEditAction,
    maxMessageAge: 1 * HOUR,
  },
  {
    type: 'contentBased',
    isBrokenBy: containsBannedTag,
    action: handleBannedTagsAction,
  },
  {
    type: 'contentBased',
    isBrokenBy: containsDiscordInvite,
    action: handleDiscordInvitesAction,
  },
  {
    type: 'contentBased',
    isBrokenBy: containsSpoilerHack,
    action: handleSpoilerHackAction,
  },
  {
    type: 'crossChannel',
    isBrokenBy: isCrossPost,
    logType: 'crossPost',
    timeframe: 15 * SECOND,
    channelCount: 3,
    action: handleCrossPostingAction,
  },
  {
    type: 'crossChannel',
    isBrokenBy: isCrossPost,
    logType: 'crossPost',
    timeframe: 25 * SECOND,
    channelCount: 4,
    action: handleCrossPostingAction,
  },
  {
    type: 'crossChannel',
    isBrokenBy: isCrossPost,
    logType: 'crossPost',
    timeframe: 40 * SECOND,
    channelCount: 5,
    action: handleCrossPostingAction,
  },
  {
    type: 'crossChannel',
    isBrokenBy: isCrossPost,
    logType: 'crossPost',
    timeframe: 1 * MINUTE,
    channelCount: 6,
    action: handleCrossPostingAction,
  },
  {
    type: 'crossChannel',
    isBrokenBy: isCrossPost,
    logType: 'crossPost',
    timeframe: 2 * MINUTE,
    channelCount: 7,
    action: handleCrossPostingAction,
  },
  {
    type: 'frequencyBased',
    isBrokenBy: anyMessage,
    timeframe: 3 * SECOND,
    frequency: 15,
    action: handleHighFrequencyAction,
  },
  {
    type: 'frequencyBased',
    isBrokenBy: anyMessage,
    timeframe: 6 * SECOND,
    frequency: 20,
    action: handleHighFrequencyAction,
  },
];
