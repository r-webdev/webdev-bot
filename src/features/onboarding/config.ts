import { channelMention, Colors, EmbedBuilder } from 'discord.js';
import { config } from '@/env.js';

export const onboardingChannelMention = (
  key: keyof typeof config.onboarding.channelIds
) => {
  const channelId = config.onboarding.channelIds[key];
  if (!config.onboarding.enabled || !channelId) {
    throw new Error(`Onboarding channel unavailable: ${key}`);
  }
  return channelMention(channelId);
};

export const buildRulesEmbed = (): EmbedBuilder =>
  new EmbedBuilder()
    .setTitle('Rules')
    .setColor(Colors.Blurple)
    .setDescription(
      [
        '1. Be respectful, civil and professional. Hate speech and discrimination will not be tolerated.',
        '2. Adhere to the Terms of Service (ToS) of Discord and other services.',
        '3. Do not DM members without prior permission.',
        '4. Do not post NSFW or NSFL content.',
        '5. Do not discuss Web3 technologies (such as NFTs or blockchain) or gambling.',
        '6. Promotion, recruitment and job seeking are strictly prohibited.',
        '7. Do not share personal information about other members.',
        '8. Use appropriate, clean, easy-to-tag usernames.',
        '9. Communication must be in English.',
        '',
        'Staff aim to keep this server welcoming and open to everyone. They reserve the right to have the final say on any activity.',
        `Use ${onboardingChannelMention('messageMods')} to report any server-related issues.`,
      ].join('\n')
    )
    .addFields(
      {
        name: 'Further Guidelines',
        value: [
          '• Pasting AI-generated answers is heavily discouraged and will lead to being marked as an **AI Answer Distributor**.',
          '• Do not DM users to bypass rules or trade help for private messages. Keep all help public.',
          `• Share your projects in ${channelMention(config.channelIds.showcase)} and follow the guidelines in ${channelMention(config.channelIds.showcaseRules)}. You may ask for feedback on non-commercial projects. Staff reserve the right to remove requests that appear to be disguised promotions.`,
        ].join('\n'),
      },
      {
        name: 'Next Steps',
        value: [
          `• Talk about development in ${onboardingChannelMention('general')}.`,
          `• Read ${onboardingChannelMention('howToGetHelp')} for tips on asking effective questions, then post in ${onboardingChannelMention('help')}.`,
          `• Discuss agentic engineering in ${onboardingChannelMention('ai')}.`,
        ].join('\n'),
      }
    )
    .setFooter({
      text: 'Select Agree below to confirm you agree to follow these rules.',
    });
