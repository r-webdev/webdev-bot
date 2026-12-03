import {
  channelMention,
  Colors,
  EmbedBuilder,
  type GuildMember,
  type User,
  userMention,
} from 'discord.js';
import { timeToString } from '@/constants/time.js';
import {
  buildDeletedMessagesDescription,
  type DeletedMessageSnapshot,
} from './util.js';

export const buildCommandEmbed = ({
  member,
  channelInfo,
  commandString,
}: {
  member: GuildMember;
  channelInfo: string;
  commandString: string;
}): EmbedBuilder =>
  new EmbedBuilder()
    .setAuthor({
      name: member.user.tag,
      iconURL: member.user.displayAvatarURL(),
    })
    .setDescription(
      `Used \`repel\` command in ${channelInfo}.\n${commandString}`
    )
    .setColor(Colors.Green);

export const buildFailedChannelsEmbed = (
  failedChannels: string[]
): EmbedBuilder =>
  new EmbedBuilder()
    .setTitle('Failed to delete messages in the following channels:')
    .setDescription(failedChannels.map((id) => channelMention(id)).join('\n'))
    .setColor(Colors.Red)
    .setTimestamp();

export const buildResultEmbed = (context: {
  target: User | GuildMember;
  member: GuildMember;
  reason: string;
  duration?: number;
  shouldSendDm: boolean;
  dmSent: boolean;
}): EmbedBuilder => {
  const footerParts = [
    context.duration
      ? `Timeout: ${timeToString(context.duration)}`
      : 'No timeout',
  ];
  if (context.shouldSendDm) {
    footerParts.push(context.dmSent ? 'DM sent' : 'DM sent error');
  }

  return new EmbedBuilder()
    .setTitle('Repel')
    .addFields(
      {
        name: 'Repelled User',
        value: userMention(context.target.id),
        inline: true,
      },
      {
        name: 'Repelled By',
        value: userMention(context.member.id),
        inline: true,
      },
      {
        name: 'Reason',
        value: context.reason,
        inline: true,
      }
    )
    .setColor(Colors.Orange)
    .setFooter({ text: footerParts.join(' • ') });
};

export const buildDeletedMessagesEmbed = (
  deletedMessages: DeletedMessageSnapshot[]
): EmbedBuilder =>
  new EmbedBuilder()
    .setTitle('Deleted Messages')
    .setDescription(buildDeletedMessagesDescription(deletedMessages))
    .setColor(Colors.Red)
    .setTimestamp();
