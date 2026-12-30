import type { Client } from 'discord.js';
import { events } from './index.js';
import { log } from '@/util/logger.js';

export const loadEvents = (client: Client) => {
  for (const event of events) {
    log('info', `Loading event: ${event.name}`, { feature: 'events' });
    client[event.once ? 'once' : 'on'](event.name, async (...args) => {
      try {
        await event.execute(...args);
      } catch (error) {
        log('error', `Error executing event ${event.name}`, {
          feature: 'events',
          error,
        });
      }
    });
  }
};
