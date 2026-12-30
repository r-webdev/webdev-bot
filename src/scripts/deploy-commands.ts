import {
  REST,
  type RESTPutAPIApplicationCommandsResult,
  Routes,
} from 'discord.js';
import { commands } from '@/common/commands/index.js';
import { config } from '@/env.js';
import { pathToFileURL } from 'node:url';
import { log } from '@/util/logger.js';

export async function deployCommands() {
  log('info', 'Deploying commands...', { feature: 'deploy-commands' });
  const commandData = [...commands.values()].map((command) => command.data);

  const rest = new REST({ version: '10' }).setToken(config.discord.token);

  try {
    const result = (await rest.put(
      Routes.applicationGuildCommands(
        config.discord.clientId,
        config.discord.serverId
      ),
      {
        body: commandData,
      }
    )) as RESTPutAPIApplicationCommandsResult;
    log(
      'info',
      `✅ Successfully deployed ${result.length} commands to guild ${config.discord.serverId}`,
      { feature: 'deploy-commands' }
    );
  } catch (error) {
    log('error', '❌ Error deploying commands', {
      feature: 'deploy-commands',
      error,
    });
  }
}

// If run directly with `node deploy.ts`
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  await deployCommands();
}
