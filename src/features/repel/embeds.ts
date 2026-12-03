import {
  channelMention,
  Colors,
  EmbedBuilder,
  type GuildMember,
  type User,
  userMention,
} from 'discord.js';
import { timeToString } from '@/constants/time.js';
import { isUserInServer } from '@/util/member.js';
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
    .setColor(Colors.Green)
    .setTimestamp();

export const buildResultEmbed = ({
  member,
  target,
  reason,
  deleteCount,
  duration,
  dm,
}: {
  member: GuildMember;
  target: User | GuildMember;
  reason: string;
  deleteCount: number;
  duration?: number;
  dm: { sent: boolean; shouldSend: boolean };
}): EmbedBuilder => {
  const targetAuthor = {
    name: isUserInServer(target)
      ? `${target.user.tag} | Repel | ${target.user.username}`
      : `${target.tag} | Repel | ${target.username}`,
    iconURL: isUserInServer(target)
      ? target.user.displayAvatarURL()
      : target.displayAvatarURL(),
  };

  const embed = new EmbedBuilder()
    .setAuthor(targetAuthor)
    .addFields(
      { name: 'Target', value: userMention(target.id), inline: true },
      { name: 'Moderator', value: userMention(member.id), inline: true },
      { name: 'Reason', value: reason, inline: true },
      { name: 'Deleted Messages', value: deleteCount.toString(), inline: true },
      {
        name: 'Timeout Duration',
        value: duration ? timeToString(duration) : 'No Timeout',
        inline: true,
      }
    )
    .setColor(Colors.Orange)
    .setTimestamp();

  if (dm.shouldSend) {
    embed.addFields({
      name: 'DM Sent',
      value: dm.sent ? 'Yes' : 'No',
      inline: true,
    });
  }

  return embed;
};

export const buildFailedChannelsEmbed = (
  failedChannels: string[]
): EmbedBuilder =>
  new EmbedBuilder()
    .setTitle('Failed to delete messages in the following channels:')
    .setDescription(failedChannels.map((id) => channelMention(id)).join('\n'))
    .setColor(Colors.Red)
    .setTimestamp();

export const buildDeletedMessagesEmbed = (
  deletedMessages: DeletedMessageSnapshot[],
  context: { target: User | GuildMember; member: GuildMember }
): EmbedBuilder =>
  new EmbedBuilder()
    .setTitle('Repel - Deleted Messages')
    .setDescription(buildDeletedMessagesDescription(deletedMessages))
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
      }
    )
    .setColor(Colors.Red)
    .setTimestamp();
