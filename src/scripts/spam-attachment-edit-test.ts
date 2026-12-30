import '../loadEnvFile.js';
import { readdir, readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { REST, Routes, type RESTPostAPIChannelMessageResult } from 'discord.js';
import { log } from '@/util/logger.js';

const ATTACHMENTS_DIR = join(process.cwd(), 'spam-test-attachments');
const IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp']);
const MAX_ATTACHMENTS = 10;

const token = process.env.SPAM_TEST_BOT_TOKEN;
const [channelId, delayArg] = process.argv.slice(2);
const delayMs = Number(delayArg ?? 3) * 1000;

if (!token || !channelId || Number.isNaN(delayMs)) {
  log(
    'error',
    'Usage: SPAM_TEST_BOT_TOKEN=... pnpm test:spam-attachments <channelId> [delaySeconds]',
    { feature: 'spam-attachment-edit-test' }
  );
  process.exit(1);
}

const fileNames = (await readdir(ATTACHMENTS_DIR))
  .filter((name) => IMAGE_EXTENSIONS.has(extname(name).toLowerCase()))
  .slice(0, MAX_ATTACHMENTS);

if (fileNames.length === 0) {
  log('error', `No images found in ${ATTACHMENTS_DIR}`, {
    feature: 'spam-attachment-edit-test',
  });
  process.exit(1);
}

const files = await Promise.all(
  fileNames.map(async (name) => ({
    name,
    data: await readFile(join(ATTACHMENTS_DIR, name)),
  }))
);

const rest = new REST({ version: '10' }).setToken(token);

const message = (await rest.post(Routes.channelMessages(channelId), {
  body: { content: 'Spam detection test: attachments will be added by edit' },
})) as RESTPostAPIChannelMessageResult;
log('info', `Posted message ${message.id}, editing in ${delayMs}ms`, {
  feature: 'spam-attachment-edit-test',
});

await sleep(delayMs);

await rest.patch(Routes.channelMessage(channelId, message.id), {
  body: {
    attachments: files.map((file, index) => ({
      id: index,
      filename: file.name,
    })),
  },
  files,
});
log('info', `Edited message ${message.id} with ${files.length} attachment(s)`, {
  feature: 'spam-attachment-edit-test',
});
