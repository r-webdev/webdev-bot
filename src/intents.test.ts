import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { GatewayIntentBits } from 'discord.js';
import { resolveIntents } from './intents.js';

void describe('resolveIntents', () => {
  void it('omits the privileged GuildMembers intent when onboarding is disabled', () => {
    const intents = resolveIntents(false);

    assert.equal(intents.includes(GatewayIntentBits.GuildMembers), false);
  });

  void it('includes the GuildMembers intent when onboarding is enabled', () => {
    const intents = resolveIntents(true);

    assert.ok(intents.includes(GatewayIntentBits.GuildMembers));
  });

  void it('always includes the base intents regardless of the flag', () => {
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

    for (const onboardingEnabled of [false, true]) {
      const intents = resolveIntents(onboardingEnabled);
      for (const intent of baseIntents) {
        assert.ok(
          intents.includes(intent),
          `expected ${intent} to be requested`
        );
      }
    }
  });
});
