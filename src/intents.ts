import { GatewayIntentBits } from 'discord.js';

const baseIntents = [
  GatewayIntentBits.Guilds,
  GatewayIntentBits.GuildModeration,
  GatewayIntentBits.GuildMessages,
  GatewayIntentBits.MessageContent,
  GatewayIntentBits.GuildVoiceStates,
  GatewayIntentBits.GuildExpressions,
  GatewayIntentBits.GuildMessageReactions,
  GatewayIntentBits.GuildMessageTyping,
];

// The gateway rejects the whole connection with "Used disallowed intents"
// when a privileged intent is requested but not enabled in the Developer
// Portal, so GuildMembers is only requested when onboarding needs it.
export function resolveIntents(
  onboardingEnabled: boolean
): GatewayIntentBits[] {
  return onboardingEnabled
    ? [...baseIntents, GatewayIntentBits.GuildMembers]
    : baseIntents;
}
