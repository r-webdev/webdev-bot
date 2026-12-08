import { ActivityType, Client } from 'discord.js';
import { loadEvents } from './common/events/load-events.js';
import { config } from './env.js';
import { resolveIntents } from './intents.js';
import { isArchiveRateLimit } from './util/rate-limits.js';

const client = new Client({
  rest: {
    timeout: 60_000,
    rejectOnRateLimit: (rateLimitData) => {
      return isArchiveRateLimit(rateLimitData);
    },
  },
  intents: resolveIntents(config.onboarding.enabled),
  presence: {
    activities: [
      { type: ActivityType.Custom, name: 'Helping you out in the community' },
    ],
    status: 'online',
  },
});

loadEvents(client);

void client.login(config.discord.token);
