import { MessageFlags, PermissionFlagsBits } from 'discord.js';
import { createSlashCommand } from '@/common/commands/create-commands.js';
import { config } from '@/env.js';
import { ErrorMessages } from '@/error-messages/index.js';
import {
  basicErrorMessage,
  basicMessage,
} from '@/util/components/basic-message.js';
import { onboardingChannelMention } from './config.js';
import { createLogger } from '@/util/logger.js';
import { isStaff } from '@/util/permissions.js';
import { buildAgreeMessage } from './agree.js';

const logger = createLogger('onboarding/send-rules');

export const sendRulesCommand = createSlashCommand({
  data: {
    name: 'send-rules',
    description: 'Post the server rules and Agree button in the rules channel',
    default_member_permissions: PermissionFlagsBits.ModerateMembers.toString(),
  },
  execute: async (interaction) => {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const respond = (component: ReturnType<typeof basicMessage>) =>
      interaction.editReply({
        components: [component],
        flags: MessageFlags.IsComponentsV2,
      });

    if (!interaction.inCachedGuild() || !isStaff(interaction.member)) {
      await respond(ErrorMessages.User.MissingPermissions);
      return;
    }

    const { enabled, channelIds } = config.onboarding;
    if (!enabled || !channelIds.rules) {
      await respond(basicErrorMessage('Onboarding is disabled.'));
      return;
    }

    try {
      const channel = await interaction.guild.channels.fetch(channelIds.rules);
      if (!channel?.isSendable()) {
        throw new Error(
          'Rules channel is unavailable or cannot receive messages'
        );
      }
      await channel.send(buildAgreeMessage());
    } catch (error) {
      logger.error('Could not post rules', {
        channelId: channelIds.rules,
        error: String(error),
      });
      await respond(
        basicErrorMessage(
          'Could not post the rules. Check the rules channel and bot permissions.'
        )
      );
      return;
    }
    await respond(
      basicMessage(`Posted the rules in ${onboardingChannelMention('rules')}.`)
    );
  },
});
