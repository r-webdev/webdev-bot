import assert from 'node:assert';
import { describe, it } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { Collection, type Message } from 'discord.js';
import { SECOND } from '../../constants/time.js';
// actions -> message cache -> constants -> rules-config -> actions is an import
// cycle; entering it at the message cache is the only order that initializes.
import '@/util/cache/recent-message-store.js';
import { handleBannedTagsAction } from './actions.js';
import type { ContentBasedRule } from './rules-config.js';

const rule = {
  type: 'contentBased',
  isBrokenBy: () => true,
  action: async () => {},
} satisfies ContentBasedRule;

void describe('spam-detection/actions -> handleBannedTagsAction', () => {
  void it('should delete messages without waiting for attachment downloads', async (context) => {
    context.mock.timers.enable({ apis: ['setTimeout'] });
    const pendingDownload = Promise.withResolvers<Response>();
    const fetchMock = context.mock.method(
      globalThis,
      'fetch',
      () => pendingDownload.promise
    );
    const bulkDelete = context.mock.fn(async () => {});
    const message = {
      id: '1',
      content: 'Spam with an image',
      channelId: '123',
      createdTimestamp: Date.now(),
      deletable: true,
      inGuild: () => true,
      author: { id: 'spammer' },
      channel: { isDMBased: () => false, bulkDelete },
      attachments: new Collection([
        [
          '1',
          {
            id: '1',
            name: 'image.png',
            size: 1024,
            spoiler: false,
            proxyURL: 'https://media.example.com/image.png',
          },
        ],
      ]),
    } as unknown as Message;

    const action = handleBannedTagsAction([message], rule);
    await setImmediate();

    assert.strictEqual(fetchMock.mock.callCount(), 1);
    assert.strictEqual(bulkDelete.mock.callCount(), 1);

    pendingDownload.resolve(new Response('image'));
    context.mock.timers.tick(10 * SECOND);
    await action;
  });
});
