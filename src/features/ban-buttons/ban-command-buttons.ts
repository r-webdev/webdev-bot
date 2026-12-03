import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  codeBlock,
  type ButtonInteraction,
  GuildMember,
  type MessageActionRowComponentBuilder,
  MessageFlags,
  PermissionFlagsBits,
} from 'discord.js';
import {
  type ButtonSubmitInteraction,
  registerButtonSubmitInteraction,
} from '@/common/interactions/button-interaction.js';
import { customId, parseCustomId } from '@/util/custom-id.js';
import { isModerator } from '@/util/permissions.js';

export type BanCommandAction = {
  label: string;
  command: 'ban' | 'softban';
  duration: string | null;
};

export type BanCommandActions = Record<string, BanCommandAction>;

export type BanCommandButtons = {
  buildButtons: (
    targetId: string
  ) => ActionRowBuilder<MessageActionRowComponentBuilder>;
};

const canUseBanCommandButtons = (interaction: ButtonInteraction): boolean => {
  if (interaction.memberPermissions?.has(PermissionFlagsBits.ModerateMembers)) {
    return true;
  }
  // An uncached member arrives as a raw API object, which has no role cache
  // for isModerator to inspect.
  if (!(interaction.member instanceof GuildMember)) {
    return false;
  }
  try {
    return isModerator(interaction.member);
  } catch {
    return false;
  }
};

const buildBanCommand = (
  targetId: string,
  action: BanCommandAction
): string => {
  if (action.command === 'softban') {
    return `/softban user:${targetId} reason:${action.label}`;
  }
  const parts = ['/ban', `user:${targetId}`, `reason:${action.label}`];
  if (action.duration) {
    parts.push(`duration:${action.duration}`);
  }
  return parts.join(' ');
};

export const createBanCommandButtons = ({
  id,
  actions,
}: {
  id: string;
  actions: BanCommandActions;
}): BanCommandButtons => {
  const handler: ButtonSubmitInteraction = {
    commandName: id,
    handler: async (interaction) => {
      if (!canUseBanCommandButtons(interaction)) {
        await interaction.reply({
          content: 'Only moderators can use these buttons.',
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const [, key, targetId] = parseCustomId(interaction.customId);
      const action = key ? actions[key] : undefined;
      if (!action || !targetId) {
        await interaction.reply({
          content: 'Unable to build the ban command.',
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const command = buildBanCommand(targetId, action);
      await interaction.reply({
        content: `# Copy and run this ban command:\n${codeBlock(command)}`,
        flags: MessageFlags.Ephemeral,
      });
    },
  };

  registerButtonSubmitInteraction(handler);

  return {
    buildButtons: (targetId: string) => {
      const row = new ActionRowBuilder<MessageActionRowComponentBuilder>();
      for (const [key, action] of Object.entries(actions)) {
        row.addComponents(
          new ButtonBuilder()
            .setCustomId(customId(id, key, targetId))
            .setLabel(action.label)
            .setStyle(
              action.command === 'softban'
                ? ButtonStyle.Secondary
                : ButtonStyle.Danger
            )
        );
      }
      return row;
    },
  };
};
