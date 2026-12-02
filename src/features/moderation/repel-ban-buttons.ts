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

const REPEL_BAN_BUTTON_ID = 'repel-ban';

type RepelBanAction = {
  key: string;
  label: string;
  command: 'ban' | 'softban';
  duration: string | null;
};

const REPEL_BAN_ACTIONS: RepelBanAction[] = [
  {
    key: 'solicit',
    label: 'Solicit/Recruit',
    command: 'ban',
    duration: '356d',
  },
  { key: 'scam', label: 'Scam', command: 'ban', duration: '356d' },
  { key: 'disruptive', label: 'Disruptive', command: 'ban', duration: '30d' },
  { key: 'hacked', label: 'Hacked', command: 'softban', duration: null },
];

export const buildRepelBanButtons = (targetId: string) => {
  const row = new ActionRowBuilder<MessageActionRowComponentBuilder>();
  for (const { key, label, command } of REPEL_BAN_ACTIONS) {
    row.addComponents(
      new ButtonBuilder()
        .setCustomId(customId(REPEL_BAN_BUTTON_ID, key, targetId))
        .setLabel(label)
        .setStyle(
          command === 'softban' ? ButtonStyle.Secondary : ButtonStyle.Danger
        )
    );
  }
  return row;
};

const canUseRepelBanButtons = (member: GuildMember): boolean => {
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

const buildBanCommand = ({
  targetId,
  action,
}: {
  targetId: string;
  action: RepelBanAction;
}): string => {
  if (action.command === 'softban') {
    return `/softban user:${targetId} reason:${action.label}`;
  }
  const parts = ['/ban', `user:${targetId}`, `reason:${action.label}`];
  if (action.duration) {
    parts.push(`duration:${action.duration}`);
  }
  return parts.join(' ');
};

const handleRepelBanButton: ButtonSubmitInteraction = {
  commandName: REPEL_BAN_BUTTON_ID,
  handler: async (interaction) => {
    const member = interaction.member as GuildMember | null;
    if (!member || !canUseRepelBanButtons(member)) {
      await interaction.reply({
        content: 'Only moderators can use these buttons.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const [, key, targetId] = parseCustomId(interaction.customId);
    const action = REPEL_BAN_ACTIONS.find((option) => option.key === key);
    if (!action || !targetId) {
      await interaction.reply({
        content: 'Unable to build the ban command.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const command = buildBanCommand({ targetId, action });

    await interaction.reply({
      content: `# Copy and run this ban command:\n\`\`\`\n${command}\n\`\`\``,
      flags: MessageFlags.Ephemeral,
    });
  },
};

registerButtonSubmitInteraction(handleRepelBanButton);
