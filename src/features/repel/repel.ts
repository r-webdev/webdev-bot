import {
  ApplicationCommandOptionType,
  ChannelType,
  channelMention,
  type ChatInputCommandInteraction,
  Colors,
  ContainerBuilder,
  type GuildMember,
  type Message,
  MessageFlags,
  roleMention,
  type TextChannel,
  TextDisplayBuilder,
  type User,
  userMention,
} from 'discord.js';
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
import {
  buildCommandEmbed,
  buildDeletedMessagesEmbed,
  buildFailedChannelsEmbed,
  buildResultEmbed,
} from './embeds.js';
import {
  checkCanRepel,
  checkCanRepelTarget,
  DEFAULT_LOOK_BACK_MS,
  DEFAULT_TIMEOUT_DURATION_MS,
  type DeletedMessageSnapshot,
  isTimedOut,
  isWithinLookback,
  resolveTimeoutDuration,
} from './util.js';

const logger = createLogger('moderation');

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
    // Bypass the member cache so the timeout check sees the current timeout state.
    target = await interaction.guild.members.fetch({
      user: targetFromOption.id,
      force: true,
    });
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
    isTimedOut(target.communicationDisabledUntilTimestamp, Date.now())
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
  const now = Date.now();
  let deleted = 0;
  const failedChannels: string[] = [];
  const deletedMessages: DeletedMessageSnapshot[] = [];

  // Collect the target's messages from each channel
  const channelMessages: Array<{
    channel: TextChannel;
    targetMessages: Map<string, Message>;
  }> = [];

  for (const channel of channels) {
    const targetMessages = new Map<string, Message>();

    for (const [id, message] of channel.messages.cache) {
      if (
        message.author &&
        message.author.id === target.id &&
        message.deletable
      ) {
        targetMessages.set(id, message);
      }
    }

    if (targetMessages.size > 0) {
      channelMessages.push({ channel, targetMessages });
    }
  }

  if (channelMessages.length === 0) {
    return { deleted: 0, failedChannels: [], deletedMessages: [] };
  }

  // Delete messages sent within the lookback window before the command was run
  await Promise.allSettled(
    channelMessages.map(async ({ channel, targetMessages }) => {
      try {
        const messagesToDelete: string[] = [];
        const snapshots: DeletedMessageSnapshot[] = [];

        for (const [id, message] of targetMessages) {
          if (isWithinLookback(now, message.createdTimestamp, lookBack)) {
            messagesToDelete.push(id);
            snapshots.push({
              channelId: message.channelId,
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

const logRepelAction = async ({
  interaction,
  member,
  target,
  duration,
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
      : channelMention(interaction.channelId);

  const failedChannelsEmbed =
    failedChannels.length > 0 ? buildFailedChannelsEmbed(failedChannels) : null;

  const embeds = [
    buildCommandEmbed({
      member,
      channelInfo,
      commandString: buildCommandString(interaction),
    }),
    buildResultEmbed({
      target,
      member,
      reason,
      duration,
      shouldSendDm: dm.shouldSend,
      dmSent: dm.sent,
    }),
    buildDeletedMessagesEmbed(deletedMessages),
    ...(failedChannelsEmbed !== null ? [failedChannelsEmbed] : []),
  ];

  const modMessage =
    interaction.options.getString(RepelOptions.MESSAGE_FOR_MODS) ?? false;
  const mentionText = modMessage
    ? `${config.roleIds.moderators.map((id) => roleMention(id)).join(' ')} - ${modMessage}`
    : undefined;

  await logToChannel({
    channel: SERVER_CHANNELS.repelLogs,
    content: {
      type: 'custom',
      options: {
        embeds,
        content: mentionText,
        components: [buildRepelBanButtons(target.id)],
      },
    },
  });
};

const RepelOptions = {
  TARGET: 'target',
  REASON: 'reason',
  LOOK_BACK: 'look_back',
  TIMEOUT_DURATION: 'timeout_duration',
  MESSAGE_FOR_MODS: 'message_for_mods',
  DM_USER: 'dm_user',
} as const;

// Target IDs with a repel currently in progress. Assumes a single bot process.
const repelsInProgress = new Set<string>();

// Rejects a repel while another repel on the same target is still running.
// The check and add must stay synchronous (no await between them) so two
// concurrent repels cannot both acquire the lock.
const withRepelTargetLock =
  (
    execute: (interaction: ChatInputCommandInteraction) => Promise<void>
  ): ((interaction: ChatInputCommandInteraction) => Promise<void>) =>
  async (interaction) => {
    const targetId = interaction.options.getUser(RepelOptions.TARGET, true).id;
    if (repelsInProgress.has(targetId)) {
      await interaction.reply({
        content: `${userMention(targetId)} is already being repelled by another moderator.`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    repelsInProgress.add(targetId);
    try {
      await execute(interaction);
    } finally {
      repelsInProgress.delete(targetId);
    }
  };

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
  execute: withRepelTargetLock(async (interaction) => {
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

    const canRepelTarget = isUserInServer(target)
      ? checkCanRepelTarget({
          isBot: target.user.bot,
          targetId: target.id,
          commandUserId: commandUser.id,
          guildOwnerId: target.guild.ownerId,
          targetRolePosition: target.roles.highest.position,
          commandUserRolePosition: commandUser.roles.highest.position,
          botRolePosition: botMember.roles.highest.position,
        })
      : { ok: true };
    if (!canRepelTarget.ok) {
      await interaction.editReply({ content: `❌ ${canRepelTarget.message}` });
      return;
    }

    // Skip repels on users who are already timed out, which avoids duplicate repel logs and ban buttons.
    if (
      isUserInServer(target) &&
      isTimedOut(target.communicationDisabledUntilTimestamp, Date.now())
    ) {
      await interaction.editReply({
        content: `${userMention(target.id)} is already timed out, thank you for your help! See repel log for a possibly earlier repel.`,
      });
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
        durationInMilliseconds: resolveTimeoutDuration(timeoutHours),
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
  }),
});
