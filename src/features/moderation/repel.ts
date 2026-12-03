import {
  ApplicationCommandOptionType,
  bold,
  channelMention,
  ChannelType,
  type ChatInputCommandInteraction,
  Colors,
  ContainerBuilder,
  EmbedBuilder,
  type GuildMember,
  type Message,
  MessageFlags,
  PermissionFlagsBits,
  type Role,
  type TextChannel,
  TextDisplayBuilder,
  time,
  TimestampStyles,
  type User,
  userMention,
} from 'discord.js';
import { clampText } from '@/util/text.js';
import { isUserInServer } from '@/util/member.js';
import { createSlashCommand } from '../../common/commands/create-commands.js';
import { HOUR, MINUTE, timeToString } from '../../constants/time.js';
import { config } from '../../env.js';
import { buildCommandString } from '../../util/build-command-string.js';
import { getPublicChannels } from '../../util/channel.js';
import { logToChannel } from '../../util/channel-logging.js';
import { SERVER_CHANNELS } from '@/constants/channels.js';
import { createLogger } from '@/util/logger.js';
import { buildRepelBanButtons } from '@/features/ban-buttons/repel-ban-buttons.js';

const logger = createLogger('moderation');

const DEFAULT_LOOK_BACK_MS = 10 * MINUTE;
const DEFAULT_TIMEOUT_DURATION_MS = 1 * HOUR;

const MAX_LOGGED_MESSAGES = 5;
const MAX_LOGGED_LINE_CONTENT = 300;
const EMBED_DESCRIPTION_LIMIT = 4096;

type DeletedMessageSnapshot = {
  channelId: string;
  authorTag: string;
  content: string;
  createdTimestamp: number;
  attachmentCount: number;
};

const isUserTimedOut = (target: GuildMember) => {
  return target.communicationDisabledUntilTimestamp
    ? target.communicationDisabledUntilTimestamp > Date.now()
    : false;
};

const checkCanRepel = ({
  commandUser,
  repelRole,
}: {
  commandUser: GuildMember;
  repelRole: Role;
}): {
  ok: boolean;
  message?: string;
} => {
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

const checkCanRepelTarget = ({
  target,
  commandUser,
  botMember,
}: {
  target: User | GuildMember;
  commandUser: GuildMember;
  botMember: GuildMember;
}): {
  ok: boolean;
  message?: string;
} => {
  if (!isUserInServer(target)) {
    return { ok: true };
  }

  if (target.user.bot) {
    return { ok: false, message: 'You cannot repel a bot.' };
  }

  if (target.id === commandUser.id) {
    return { ok: false, message: 'You cannot repel yourself.' };
  }

  const isTargetServerOwner = target.id === target.guild.ownerId;
  if (isTargetServerOwner) {
    return { ok: false, message: 'You cannot repel the server owner.' };
  }

  if (target.roles.highest.position >= commandUser.roles.highest.position) {
    return {
      ok: false,
      message: 'You cannot repel this user due to role hierarchy.',
    };
  }

  if (target.roles.highest.position >= botMember.roles.highest.position) {
    return {
      ok: false,
      message: 'I cannot repel this user due to role hierarchy.',
    };
  }

  return { ok: true };
};

const sendReasonToTarget = async ({
  target,
  reason,
  guildName,
  timeoutDuration,
}: {
  target: GuildMember | User;
  reason: string;
  guildName: string;
  timeoutDuration?: number;
}): Promise<boolean> => {
  const parts: string[] = [];
  parts.push(`You have been repelled from **${guildName}**.`);
  if (timeoutDuration && timeoutDuration > 0) {
    parts.push(`You have been timed out for ${timeToString(timeoutDuration)}.`);
  }
  parts.push(`**Reason:** ${reason}`);
  const messageContent = parts.join('\n');

  const containerComponent = new ContainerBuilder()
    .setAccentColor(Colors.DarkRed)
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(messageContent)
    );
  try {
    await target.send({
      flags: MessageFlags.IsComponentsV2,
      components: [containerComponent],
    });
    return true;
  } catch {
    return false;
  }
};

const getTargetFromInteraction = async (
  interaction: ChatInputCommandInteraction
): Promise<GuildMember | User> => {
  const targetFromOption = interaction.options.getUser(
    RepelOptions.TARGET,
    true
  );
  let target: User | GuildMember | null = null;
  if (!interaction.inGuild() || interaction.guild === null) {
    return targetFromOption;
  }
  try {
    target = await interaction.guild.members.fetch(targetFromOption.id);
  } catch (error) {
    logger.error('Error fetching target as guild member:', error);
    target = targetFromOption;
  }
  return target;
};

const handleTimeout = async ({
  target,
  durationInMilliseconds,
}: {
  target: GuildMember | User;
  durationInMilliseconds: number;
}): Promise<number> => {
  if (
    durationInMilliseconds === 0 ||
    !isUserInServer(target) ||
    isUserTimedOut(target)
  ) {
    return 0;
  }
  try {
    await target.timeout(durationInMilliseconds, 'Repel command executed');
    return durationInMilliseconds;
  } catch (error) {
    logger.error('Error applying timeout to user:', error);
    return 0;
  }
};

const getTextChannels = (interaction: ChatInputCommandInteraction) => {
  if (!interaction.inGuild() || !interaction.guild) {
    logger.error('Interaction is not in a guild');
    return [];
  }
  const channels = Array.from(getPublicChannels(interaction.guild).values());
  return [
    interaction.channel as TextChannel,
    ...channels.filter((channel) => channel.id !== interaction.channelId),
  ];
};

const handleDeleteMessages = async ({
  target,
  channels,
  lookBack,
}: {
  target: GuildMember | User;
  channels: TextChannel[];
  lookBack: number;
}) => {
  let deleted = 0;
  const failedChannels: string[] = [];
  const deletedMessages: DeletedMessageSnapshot[] = [];

  // Collect all target messages from all channels and find the latest timestamp
  const channelMessages: Array<{
    channel: TextChannel;
    targetMessages: Map<string, Message>;
  }> = [];
  let latestMessageTimestamp = 0;

  for (const channel of channels) {
    const targetMessages = new Map<string, Message>();

    for (const [id, message] of channel.messages.cache) {
      if (
        message.author &&
        message.author.id === target.id &&
        message.deletable
      ) {
        targetMessages.set(id, message);
        latestMessageTimestamp = Math.max(
          latestMessageTimestamp,
          message.createdTimestamp
        );
      }
    }

    if (targetMessages.size > 0) {
      channelMessages.push({ channel, targetMessages });
    }
  }

  // If no messages found from the target user, return early
  if (latestMessageTimestamp === 0) {
    return { deleted: 0, failedChannels: [], deletedMessages: [] };
  }

  // Delete messages within the lookback window from the latest message
  await Promise.allSettled(
    channelMessages.map(async ({ channel, targetMessages }) => {
      try {
        const messagesToDelete: string[] = [];
        const snapshots: DeletedMessageSnapshot[] = [];

        for (const [id, message] of targetMessages) {
          if (latestMessageTimestamp - message.createdTimestamp < lookBack) {
            messagesToDelete.push(id);
            snapshots.push({
              channelId: message.channelId,
              authorTag: message.author.tag,
              content: message.content,
              createdTimestamp: message.createdTimestamp,
              attachmentCount: message.attachments.size,
            });
          }
        }

        if (messagesToDelete.length === 0) {
          return;
        }
        await channel.bulkDelete(messagesToDelete, true);
        deleted += messagesToDelete.length;
        deletedMessages.push(...snapshots);
      } catch (error) {
        logger.error(
          `Error deleting messages in channel ${channel.name}:`,
          error
        );
        failedChannels.push(channel.id);
        throw error;
      }
    })
  );
  if (failedChannels.length > 0) {
    logger.error(
      `Failed to delete messages in ${failedChannels.length} channel(s).`
    );
  }
  return { deleted, failedChannels, deletedMessages };
};

const buildDeletedMessagesEmbed = (
  deletedMessages: DeletedMessageSnapshot[],
  context: { target: User | GuildMember; member: GuildMember }
): EmbedBuilder => {
  const sorted = [...deletedMessages].sort(
    (first, second) => first.createdTimestamp - second.createdTimestamp
  );
  const latest = sorted.slice(-MAX_LOGGED_MESSAGES);

  const lines = latest.map((message) => {
    const timestamp = time(
      Math.floor(message.createdTimestamp / 1000),
      TimestampStyles.ShortTime
    );
    const singleLineContent = message.content.replace(/\s*\n\s*/g, ' ');
    const body = singleLineContent
      ? clampText(singleLineContent, MAX_LOGGED_LINE_CONTENT)
      : '(no text content)';
    const attachmentNote =
      message.attachmentCount > 0
        ? ` [${message.attachmentCount} attachment${message.attachmentCount === 1 ? '' : 's'}]`
        : '';
    return `${timestamp} ${channelMention(message.channelId)} ${bold(message.authorTag)}: ${body}${attachmentNote}`;
  });

  if (deletedMessages.length > latest.length) {
    lines.push(
      `Showing latest ${latest.length} of ${deletedMessages.length} deleted messages.`
    );
  }

  return new EmbedBuilder()
    .setTitle('Repel - Deleted Messages')
    .setDescription(clampText(lines.join('\n'), EMBED_DESCRIPTION_LIMIT))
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
};

const logRepelAction = async ({
  interaction,
  member,
  target,
  duration,
  deleteCount,
  deletedMessages,
  reason,
  failedChannels,
  dm,
}: {
  interaction: ChatInputCommandInteraction;
  member: GuildMember;
  target: User | GuildMember;
  reason: string;
  duration?: number;
  deleteCount: number;
  deletedMessages: DeletedMessageSnapshot[];
  failedChannels: string[];
  dm: {
    sent: boolean;
    shouldSend: boolean;
  };
}) => {
  const channelInfo =
    interaction.channel?.type === ChannelType.GuildVoice
      ? `**${interaction.channel.name}** voice chat`
      : `<#${interaction.channelId}>`;
  const memberAuthor = {
    name: member.user.tag,
    iconURL: member.user.displayAvatarURL(),
  };
  const targetAuthor = {
    name: isUserInServer(target)
      ? `${target.user.tag} | Repel | ${target.user.username}`
      : `${target.tag} | Repel | ${target.username}`,
    iconURL: isUserInServer(target)
      ? target.user.displayAvatarURL()
      : target.displayAvatarURL(),
  };

  const commandEmbed = new EmbedBuilder()
    .setAuthor(memberAuthor)
    .setDescription(
      `Used \`repel\` command in ${channelInfo}.\n${buildCommandString(interaction)}`
    )
    .setColor('Green')
    .setTimestamp();
  const resultEmbed = new EmbedBuilder()
    .setAuthor(targetAuthor)
    .addFields(
      {
        name: 'Target',
        value: `<@${target.id}>`,
        inline: true,
      },
      {
        name: 'Moderator',
        value: `<@${member.id}>`,
        inline: true,
      },
      {
        name: 'Reason',
        value: reason,
        inline: true,
      },
      {
        name: 'Deleted Messages',
        value: deleteCount.toString(),
        inline: true,
      },
      {
        name: 'Timeout Duration',
        value: duration ? `${timeToString(duration)}` : 'No Timeout',
        inline: true,
      }
    )
    .setColor('Orange')
    .setTimestamp();

  if (dm.shouldSend) {
    resultEmbed.addFields({
      name: 'DM Sent',
      value: dm.sent ? 'Yes' : 'No',
      inline: true,
    });
  }

  const failedChannelsEmbed =
    failedChannels.length > 0
      ? new EmbedBuilder()
          .setTitle('Failed to delete messages in the following channels:')
          .setDescription(failedChannels.map((id) => `<#${id}>`).join('\n'))
          .setColor('Red')
          .setTimestamp()
      : null;

  const modMessage =
    interaction.options.getString(RepelOptions.MESSAGE_FOR_MODS) ?? false;
  const mentionText = modMessage
    ? `${config.roleIds.moderators.map((id) => `<@&${id}>`).join(' ')} - ${modMessage}`
    : undefined;
  const embed = [
    commandEmbed,
    resultEmbed,
    ...(failedChannelsEmbed !== null ? [failedChannelsEmbed] : []),
  ];

  await logToChannel({
    channel: SERVER_CHANNELS.repelLogs,
    content: {
      type: 'custom',
      options: {
        embeds: embed,
        content: mentionText,
        components: [buildRepelBanButtons(target.id)],
      },
    },
  });

  if (deletedMessages.length > 0) {
    await logToChannel({
      channel: SERVER_CHANNELS.spamDetection,
      content: {
        type: 'embed',
        embed: buildDeletedMessagesEmbed(deletedMessages, { target, member }),
      },
    });
  }
};

const RepelOptions = {
  TARGET: 'target',
  REASON: 'reason',
  LOOK_BACK: 'look_back',
  TIMEOUT_DURATION: 'timeout_duration',
  MESSAGE_FOR_MODS: 'message_for_mods',
  DM_USER: 'dm_user',
} as const;

export const repelCommand = createSlashCommand({
  data: {
    name: 'repel',
    description: 'Remove recent messages and timeout a user',
    options: [
      {
        name: RepelOptions.TARGET,
        required: true,
        type: ApplicationCommandOptionType.User,
        description: 'The user to timeout and remove messages from',
      },
      {
        name: RepelOptions.REASON,
        required: true,
        type: ApplicationCommandOptionType.String,
        description: 'Reason for the timeout and message removal',
      },
      {
        name: RepelOptions.LOOK_BACK,
        required: false,
        type: ApplicationCommandOptionType.Integer,
        description: `How far back to look for messages to delete in minutes (default: ${timeToString(
          DEFAULT_LOOK_BACK_MS
        )})`,
        choices: [
          {
            name: '10 minutes (Default)',
            value: 10 * MINUTE,
          },
          {
            name: '30 minutes',
            value: 30 * MINUTE,
          },
          {
            name: '1 hour',
            value: 1 * HOUR,
          },
          {
            name: '3 hours',
            value: 3 * HOUR,
          },
        ],
      },
      {
        name: RepelOptions.TIMEOUT_DURATION,
        required: false,
        type: ApplicationCommandOptionType.Integer,
        description: `Duration of the timeout in hours (default: ${timeToString(DEFAULT_TIMEOUT_DURATION_MS)})`,
        min_value: 0,
        max_value: 24,
      },
      {
        name: RepelOptions.MESSAGE_FOR_MODS,
        required: false,
        type: ApplicationCommandOptionType.String,
        description: 'Optional message to include for moderators in the log',
      },
      {
        name: RepelOptions.DM_USER,
        required: false,
        type: ApplicationCommandOptionType.Boolean,
        description:
          'Whether to DM the user about the repel action (Defaults to true)',
      },
    ],
  },
  execute: async (interaction) => {
    if (!interaction.inGuild() || !interaction.guild) {
      await interaction.reply({
        content: 'This command can only be used in a server.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (!interaction.isChatInputCommand()) {
      return;
    }
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const repelRole = interaction.guild.roles.cache.get(config.roleIds.repel);
    if (!repelRole) {
      await interaction.editReply({
        content:
          '❌ Repel role is not configured correctly. Please contact an administrator.',
      });
      return;
    }

    const target = await getTargetFromInteraction(interaction);

    const commandUser = interaction.member as GuildMember;

    const canRepel = checkCanRepel({ commandUser, repelRole });
    if (!canRepel.ok) {
      await interaction.editReply({ content: `❌ ${canRepel.message}` });
      return;
    }

    const botMember = interaction.guild.members.me;
    if (!botMember) {
      await interaction.editReply({
        content: '❌ Unable to verify my permissions in the server.',
      });
      return;
    }

    const canRepelTarget = checkCanRepelTarget({
      target,
      commandUser,
      botMember,
    });
    if (!canRepelTarget.ok) {
      await interaction.editReply({ content: `❌ ${canRepelTarget.message}` });
      return;
    }

    try {
      const reason = interaction.options.getString(RepelOptions.REASON, true);
      const lookBack = interaction.options.getInteger(RepelOptions.LOOK_BACK);
      const timeoutHours = interaction.options.getInteger(
        RepelOptions.TIMEOUT_DURATION
      );

      const timeout = await handleTimeout({
        target: target,
        durationInMilliseconds:
          timeoutHours !== null
            ? timeoutHours * HOUR
            : DEFAULT_TIMEOUT_DURATION_MS,
      });

      const channels = getTextChannels(interaction);

      const { deleted, failedChannels, deletedMessages } =
        await handleDeleteMessages({
          channels,
          target: target,
          lookBack: lookBack ?? DEFAULT_LOOK_BACK_MS,
        });

      const shouldDMUser =
        interaction.options.getBoolean(RepelOptions.DM_USER) ?? true;
      let dmSent = false;
      if (shouldDMUser) {
        dmSent = await sendReasonToTarget({
          target,
          reason,
          guildName: interaction.guild.name,
          timeoutDuration: timeout,
        });
      }

      void logRepelAction({
        interaction,
        member: commandUser,
        target,
        reason,
        duration: timeout,
        deleteCount: deleted,
        deletedMessages,
        failedChannels,
        dm: {
          sent: dmSent,
          shouldSend: shouldDMUser,
        },
      });

      await interaction.editReply({
        content: `Deleted ${deleted} message(s).`,
      });
    } catch (error) {
      logger.error('Error executing repel command:', error);
      await interaction.editReply({
        content: 'Something went wrong while executing the repel command.',
      });
    }
  },
});
