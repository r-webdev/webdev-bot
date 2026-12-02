import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  type GuildMember,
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
  // Button label, also used as the ban reason in the generated command.
  label: string;
  // Dyno command to generate: a timed ban or a softban (message purge).
  command: 'ban' | 'softban';
  // Dyno duration syntax (e.g. 30d, 356d). Only applies to 'ban'.
  duration: string | null;
};

// Keyed by the short identifier stored in the button custom id.
export type BanCommandActions = Record<string, BanCommandAction>;

export type BanCommandButtons = {
  buildButtons: (
    targetId: string
  ) => ActionRowBuilder<MessageActionRowComponentBuilder>;
};

const canUseBanCommandButtons = (member: GuildMember): boolean => {
  if (member.permissions.has(PermissionFlagsBits.ModerateMembers)) {
    return true;
  }
  // isModerator throws when moderator roles are not configured; treat that as
  // "not a moderator" rather than letting the button handler blow up.
  try {
    return isModerator(member);
  } catch {
    return false;
  }
};

const buildBanCommand = (
  targetId: string,
  action: BanCommandAction
): string => {
  // Softban has no duration (it bans then immediately unbans to purge messages).
  if (action.command === 'softban') {
    return `/softban user:${targetId} reason:${action.label}`;
  }
  // Duration is placed last so a moderator can quickly adjust it before running.
  const parts = ['/ban', `user:${targetId}`, `reason:${action.label}`];
  if (action.duration) {
    parts.push(`duration:${action.duration}`);
  }
  return parts.join(' ');
};

/**
 * Creates a reusable group of moderator-only "ban suggestion" buttons.
 *
 * Each group is identified by a unique `id` (the first segment of the button
 * custom id) and carries its own set of reason/duration actions, so different
 * features can offer different selections. Clicking a button replies, ephemeral
 * and moderator-only, with a copyable Dyno ban command pre-filled for the target.
 *
 * Calling this registers the button handler as a side effect, so invoke it once
 * at module load.
 */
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
      const member = interaction.member as GuildMember | null;
      if (!member || !canUseBanCommandButtons(member)) {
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
        content: `# Copy and run this ban command:\n\`\`\`\n${command}\n\`\`\``,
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
