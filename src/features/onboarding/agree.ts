import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
  userMention,
  type ButtonInteraction,
  type GuildMember,
} from 'discord.js';
import { registerButtonSubmitInteraction } from '@/common/interactions/button-interaction.js';
import { prisma } from '@/db/prisma.js';
import { config } from '@/env.js';
import { customId } from '@/util/custom-id.js';
import { createLogger } from '@/util/logger.js';
import { buildRulesEmbed, onboardingChannelMention } from './config.js';
import { isLevel, LevelEvent } from './constants.js';
import { isExemptFromLevels } from './exemptions.js';
import { nextLevel } from './level.js';
import { applyLevelRoles } from './roles.js';

const logger = createLogger('onboarding/agree');
const agreeId = customId('onboarding', 'agree');

export const buildAgreeMessage = () => ({
  embeds: [buildRulesEmbed()],
  components: [
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId(agreeId)
        .setLabel('Agree')
        .setStyle(ButtonStyle.Success)
    ),
  ],
});

const recordAgreement = async (member: GuildMember): Promise<boolean> => {
  const userId = member.id;
  const where = { userId };
  const progress =
    (await prisma.memberProgress.findUnique({ where })) ??
    (await prisma.memberProgress.upsert({
      where,
      create: { userId },
      update: { userId },
    }));
  if (!isLevel(progress.level)) {
    throw new Error(`Invalid onboarding level for ${userId}`);
  }
  const target = nextLevel(progress.level, LevelEvent.Agree);
  if (target === progress.level) {
    await applyLevelRoles(await member.fetch(true), target, 'restore');
    return false;
  }

  try {
    await applyLevelRoles(member, target);
    // Only the click that advances the stored level may send a welcome.
    const result = await prisma.memberProgress.updateMany({
      where: { userId, level: progress.level },
      data: { level: target },
    });
    if (result.count === 1) {
      return true;
    }
  } catch (error) {
    await reconcileRoles(member);
    throw error;
  }
  await reconcileRoles(member);
  return false;
};

const reconcileRoles = async (member: GuildMember) => {
  const progress = await prisma.memberProgress.findUniqueOrThrow({
    where: { userId: member.id },
  });
  if (!isLevel(progress.level)) {
    throw new Error(`Invalid onboarding level for ${member.id}`);
  }
  await applyLevelRoles(await member.fetch(true), progress.level);
};

const handleAgree = async (interaction: ButtonInteraction) => {
  const { enabled, channelIds } = config.onboarding;
  if (
    !enabled ||
    !interaction.guild ||
    interaction.channelId !== channelIds.rules ||
    isExemptFromLevels(interaction.user)
  ) {
    return;
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const userId = interaction.user.id;
  let promoted: boolean;
  try {
    const member = await interaction.guild.members.fetch(userId);
    promoted = await recordAgreement(member);
  } catch (error) {
    logger.error('Could not record agreement', {
      userId,
      error: String(error),
    });
    await interaction.editReply(
      'Could not confirm your agreement. Please try again.'
    );
    return;
  }
  if (!promoted) {
    await interaction.editReply(
      'You’ve already agreed. Your level roles are up to date.'
    );
    return;
  }

  const instructions = `Run \`/onboarding\` in ${onboardingChannelMention('botCommands')} to get started.`;
  try {
    if (!interaction.channel?.isSendable()) {
      throw new Error('Cannot send to the rules channel');
    }
    await interaction.channel.send({
      content: `Welcome to the server, ${userMention(userId)}! ${instructions}`,
      allowedMentions: { users: [userId] },
    });
  } catch (error) {
    logger.error('Could not send public welcome', {
      userId,
      error: String(error),
    });
    await interaction.editReply(`Welcome! ${instructions}`);
    return;
  }
  await interaction.editReply('Thanks for agreeing to the rules!');
};

registerButtonSubmitInteraction({
  commandName: 'onboarding',
  handler: async (interaction) => {
    if (interaction.customId === agreeId) {
      await handleAgree(interaction);
    }
  },
});
