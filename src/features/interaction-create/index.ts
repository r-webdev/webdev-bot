import { ApplicationCommandType, Events, MessageFlags } from 'discord.js';
import { commands } from '@/common/commands/index.js';
import { createEvent } from '@/common/events/create-event.js';
import { handleAutoCompleteInteraction } from '@/common/interactions/autocomplete-interaction.js';
import { handleButtonInteraction } from '@/common/interactions/button-interaction.js';
import { handleModalInteraction } from '@/common/interactions/modal-interaction.js';
import { handleSelectMenuInteraction } from '@/common/interactions/select-menu-interaction.js';
import { isAllowedServer } from '@/util/server-guard.js';
import { log } from '@/util/logger.js';

export const interactionCreateEvent = createEvent(
  {
    name: Events.InteractionCreate,
  },
  async (interaction) => {
    if (!interaction.guildId || !isAllowedServer(interaction.guildId)) {
      log(
        'info',
        `⚠️ Command blocked from unauthorized server: ${interaction.guildId}`,
        { feature: 'interactions' }
      );
      if (interaction.isRepliable()) {
        await interaction.reply({
          content: '❌ This bot is not authorized to operate in this server.',
          flags: MessageFlags.Ephemeral,
        });
      }
      return;
    }
    if (interaction.isButton()) {
      log(
        'info',
        `Received button interaction with custom ID: ${interaction.customId}`,
        { feature: 'interactions' }
      );
      await handleButtonInteraction(interaction);
      return;
    }

    if (interaction.isModalSubmit()) {
      log(
        'info',
        `Received modal submit interaction with custom ID: ${interaction.customId}`,
        { feature: 'interactions' }
      );
      await handleModalInteraction(interaction);
      return;
    }

    if (interaction.isStringSelectMenu()) {
      log(
        'info',
        `Received select menu interaction with custom ID: ${interaction.customId}`,
        { feature: 'interactions' }
      );
      await handleSelectMenuInteraction(interaction);
      return;
    }

    if (interaction.isAutocomplete()) {
      log(
        'info',
        `Received autocomplete interaction with custom ID: ${interaction.commandName}`,
        { feature: 'interactions' }
      );
      await handleAutoCompleteInteraction(interaction);
      return;
    }

    if (
      !interaction.isChatInputCommand() &&
      !interaction.isMessageContextMenuCommand() &&
      !interaction.isUserContextMenuCommand()
    ) {
      return;
    }

    const command = commands.get(interaction.commandName);

    if (command === undefined) {
      throw new Error(`Command ${interaction.commandName} not found`);
    }

    if (command.commandType === ApplicationCommandType.ChatInput) {
      if (!interaction.isChatInputCommand()) {
        throw new Error(
          'Command type mismatch: expected ChatInput interaction'
        );
      }
      await command.execute(interaction);
    } else if (command.commandType === ApplicationCommandType.Message) {
      if (!interaction.isMessageContextMenuCommand()) {
        throw new Error(
          'Command type mismatch: expected Message context menu interaction'
        );
      }
      await command.execute(interaction);
    } else if (command.commandType === ApplicationCommandType.User) {
      if (!interaction.isUserContextMenuCommand()) {
        throw new Error(
          'Command type mismatch: expected User context menu interaction'
        );
      }
      await command.execute(interaction);
    }
  }
);
