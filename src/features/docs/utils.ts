import { type CommandInteraction, MessageFlags } from 'discord.js';
import { logToChannel } from '@/util/channel-logging.js';
import type { FeatureData } from './baseline.js';
import type { ProviderConfig } from './types.js';
import { log } from '@/util/logger.js';

export const SEARCH_TERM = '%SEARCH%';
export const TERM = '%TERM%';

export const getSearchUrl = (url: string, search: string) => {
  return url.replace(SEARCH_TERM, encodeURIComponent(search));
};

export const createBaseConfig = (options: {
  color: number;
  icon: string;
  commandDescription: string;
  directUrl?: string;
}): Pick<
  ProviderConfig,
  'color' | 'icon' | 'commandDescription' | 'directUrl'
> => options;

export const executeDocCommand = async (
  config: ProviderConfig,
  interaction: CommandInteraction
): Promise<void> => {
  if (interaction.replied || interaction.deferred) {
    return;
  }

  try {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  } catch (error) {
    log('error', 'deferReply FAILED', { feature: 'docs', error });
    return;
  }

  if (!interaction.isChatInputCommand()) {
    return;
  }

  const query = interaction.options.getString('query', true).trim();

  try {
    const items = await config.getFilteredData(query);

    if (items.length === 0) {
      await interaction.editReply({
        content: `No results found for "${query}"`,
      });
      return;
    }

    const collection = config.createCollection(items);
    const { selectRow, buttonRow } = config.createActionBuilders(collection);

    const choiceInteraction = await interaction.editReply({
      content: config.getSelectionMessage(query),
      components: [selectRow, buttonRow],
    });

    const collector = choiceInteraction.createMessageComponentCollector({
      filter: (componentInteraction) =>
        componentInteraction.user.id === interaction.user.id,
    });

    collector.once('collect', async (componentInteraction) => {
      if (componentInteraction.isStringSelectMenu()) {
        const selectedSet = new Set(componentInteraction.values);
        const selectedItems = collection.filter((_, key) =>
          selectedSet.has(key)
        );
        const selectedTitles = selectedItems.map(config.getDisplayTitle);

        await interaction.editReply({
          content: config.getDisplayMessage(selectedTitles),
          components: [],
        });

        const embeds = config.createResultEmbeds(selectedItems);

        void logToChannel({
          channel: interaction.channel,
          content: {
            type: 'embed',
            embed: embeds,
            content: interaction.options.getUser('user')
              ? `<@${interaction.options.getUser('user')?.id}>`
              : undefined,
          },
        });
      } else if (componentInteraction.isButton()) {
        log('info', 'Documentation command cancelled by user.', {
          feature: 'docs',
        });
        await interaction.deleteReply();
      }
    });
  } catch (error) {
    log('error', 'executeDocCommand FAILED', { feature: 'docs', error });
    await interaction.editReply({ content: `Error: ${String(error)}` });
  }
};

export const NON_BASELINE_FEATURES = [
  'display-grid-lanes',
  'grid-lanes',
  'navigator-modelcontext',
  'numeric-seperators',
  'open-closed',
  'rect-xywx',
  'single-color-gradients',
  'text-wrap-mode',
  'text-wrap-nowrap',
  'text-wrap-stable',
  'text-wrap-style',
  'web-install',
];
export const getBaselineFeatures = (
  originalFeatures: Record<string, unknown>,
  nonFeatureKeys: string[] = NON_BASELINE_FEATURES
): Record<string, FeatureData> => {
  const features = { ...originalFeatures };
  for (const nonFeature of nonFeatureKeys) {
    delete features[nonFeature];
  }
  return features as Record<string, FeatureData>;
};
