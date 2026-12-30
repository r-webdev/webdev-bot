import type { AutocompleteInteraction } from 'discord.js';
import { log } from '@/util/logger.js';

export type AutoCompleteSubmitInteraction = {
  commandName: string;
  handler: (interaction: AutocompleteInteraction) => Promise<void> | void;
};

export const autoCompleteInteractions = new Map<
  string,
  AutoCompleteSubmitInteraction
>();

export const registerAutocompleteInteraction = (
  interaction: AutoCompleteSubmitInteraction
) => {
  log(
    'info',
    `Registering autocomplete interaction: ${interaction.commandName}`,
    { feature: 'interactions' }
  );
  autoCompleteInteractions.set(interaction.commandName, interaction);
};

export const handleAutoCompleteInteraction = async (
  interaction: AutocompleteInteraction
): Promise<void> => {
  const { commandName } = interaction;
  await autoCompleteInteractions.get(commandName)?.handler(interaction);
};
