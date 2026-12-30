#!/usr/bin/env node

/**
 * Standalone script for synchronizing guides to Discord channel
 * Usage: npm run sync-guides [--initialize]
 */

import { Client, GatewayIntentBits } from 'discord.js';
import { config } from '@/env.js';
import {
  initializeGuidesChannel,
  syncGuidesToChannel,
} from '@/util/post-guides.js';
import { log } from '@/util/logger.js';

async function main() {
  const args = process.argv.slice(2);
  const shouldInitialize = args.includes('--initialize');

  if (!config.channelIds.guides) {
    log('error', '❌ GUIDES_CHANNEL_ID environment variable is required', {
      feature: 'guides',
    });
    log('error', 'Please set it in your environment variables', {
      feature: 'guides',
    });
    process.exit(1);
  }

  log('info', `🤖 Starting Discord client for guide sync...`, {
    feature: 'guides',
  });

  const client = new Client({
    intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages],
  });

  try {
    await client.login(config.discord.token);
    log('info', `✅ Logged in as ${client.user?.tag}`, { feature: 'guides' });

    if (shouldInitialize) {
      log(
        'info',
        '🚀 Initializing guides channel (will post all guides fresh)...',
        { feature: 'guides' }
      );
      await initializeGuidesChannel(client, config.channelIds.guides);
    } else {
      log('info', '🔄 Synchronizing guides...', { feature: 'guides' });
      await syncGuidesToChannel(client, config.channelIds.guides);
    }

    log('info', '✅ Guide synchronization completed successfully', {
      feature: 'guides',
    });
  } catch (error) {
    log('error', '❌ Guide synchronization failed', {
      feature: 'guides',
      error,
    });
    process.exit(1);
  } finally {
    await client.destroy();
    log('info', '👋 Discord client disconnected', { feature: 'guides' });
  }
}

main().catch((error) => {
  log('error', '❌ Unexpected error', { feature: 'guides', error });
  process.exit(1);
});
