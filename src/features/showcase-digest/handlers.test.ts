import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Collection } from 'discord.js';
import type { Guild } from 'discord.js';

const requiredEnvVars = [
  'DISCORD_TOKEN',
  'CLIENT_ID',
  'SERVER_ID',
  'REPEL_ROLE_ID',
  'REGULAR_ROLE_ID',
  'TAG_ACCESS_ROLE_ID',
  'DIGEST_ROLE_ID',
  'REPEL_LOG_CHANNEL_ID',
  'GUIDES_CHANNEL_ID',
  'ADVENT_OF_CODE_CHANNEL_ID',
  'SHOWCASE_CHANNEL_ID',
  'SHOWCASE_LOG_CHANNEL_ID',
  'SHOWCASE_RULES_CHANNEL_ID',
  'SHOWCASE_DIGEST_CHANNEL_ID',
  'SPAM_DETECTION_CHANNEL_ID',
  'ARCHIVE_CATEGORY_ID',
  'DATABASE_URL',
  'ONBOARDING_LEVEL_0_ROLE_ID',
  'ONBOARDING_LEVEL_1_ROLE_ID',
  'ONBOARDING_LEVEL_2_ROLE_ID',
  'ONBOARDING_LEVEL_3_ROLE_ID',
];
for (const envVar of requiredEnvVars) {
  process.env[envVar] = 'test-value';
}
process.env.MODERATORS_ROLE_IDS = 'mod-role-id';
process.env.SHOWCASE_WINNER_ROLE_ID = 'winner-role-id';

const { fetchPostAuthorIds, syncShowcaseWinnerRole } =
  await import('./handlers.js');
const { createShowcaseMessageContent } =
  await import('@/features/showcase/util.js');

const BOT_ID = '9999';
const ROLE_ID = 'winner-role-id';

type MockPost = {
  ownerId: string | null;
  starterContent?: string | null;
  isThread?: boolean;
};

type MockGuildOptions = {
  posts?: Record<string, MockPost>;
  members?: Record<string, { hasRole: boolean }>;
  cachedRoleHolderIds?: string[];
};

type RoleCall = { action: 'add' | 'remove'; userId: string };

const showcaseContent = (authorId: string) =>
  createShowcaseMessageContent({
    authorId,
    link: 'https://example.com',
    description: 'A project',
  });

function createMockGuild({
  posts = {},
  members = {},
  cachedRoleHolderIds = [],
}: MockGuildOptions) {
  const calls: RoleCall[] = [];

  const memberMocks = Object.fromEntries(
    Object.entries(members).map(([userId, { hasRole }]) => {
      const roles = new Set(hasRole ? [ROLE_ID] : []);
      return [
        userId,
        {
          id: userId,
          roles: {
            cache: { has: (id: string) => roles.has(id) },
            add: async (id: string) => {
              calls.push({ action: 'add', userId });
              roles.add(id);
            },
            remove: async (id: string) => {
              calls.push({ action: 'remove', userId });
              roles.delete(id);
            },
          },
        },
      ];
    })
  );

  const guild = {
    client: { user: { id: BOT_ID } },
    channels: {
      fetch: async (id: string) => {
        const post = posts[id];
        if (!post) {
          throw new Error(`Unknown channel ${id}`);
        }
        return {
          id,
          ownerId: post.ownerId,
          isThread: () => post.isThread ?? true,
          fetchStarterMessage: async () =>
            post.starterContent === null || post.starterContent === undefined
              ? null
              : { content: post.starterContent },
        };
      },
    },
    members: {
      fetch: async (userId: string) => {
        const member = memberMocks[userId];
        if (!member) {
          throw new Error(`Unknown member ${userId}`);
        }
        return member;
      },
    },
    roles: {
      fetch: async () => ({
        members: new Collection(
          cachedRoleHolderIds.map((id) => [id, { id }] as const)
        ),
      }),
    },
  } as unknown as Guild;

  return { guild, calls };
}

void describe('fetchPostAuthorIds', () => {
  void it('reads the author from the starter message of bot-created posts', async () => {
    const { guild } = createMockGuild({
      posts: {
        p1: { ownerId: BOT_ID, starterContent: showcaseContent('1001') },
      },
    });
    assert.deepEqual([...(await fetchPostAuthorIds(guild, ['p1']))], ['1001']);
  });

  void it('uses the thread owner for posts created by users', async () => {
    const { guild } = createMockGuild({
      posts: { p1: { ownerId: '1001' } },
    });
    assert.deepEqual([...(await fetchPostAuthorIds(guild, ['p1']))], ['1001']);
  });

  void it('never returns the bot when the author cannot be resolved', async () => {
    const { guild } = createMockGuild({
      posts: {
        p1: { ownerId: BOT_ID, starterContent: 'No author footer here' },
        p2: { ownerId: BOT_ID, starterContent: null },
      },
    });
    assert.equal((await fetchPostAuthorIds(guild, ['p1', 'p2'])).size, 0);
  });

  void it('skips posts that cannot be fetched or are not threads', async () => {
    const { guild } = createMockGuild({
      posts: {
        p2: { ownerId: '1002', isThread: false },
        p3: { ownerId: '1003' },
      },
    });
    assert.deepEqual(
      [...(await fetchPostAuthorIds(guild, ['missing', 'p2', 'p3']))],
      ['1003']
    );
  });

  void it('deduplicates authors with several winning posts', async () => {
    const { guild } = createMockGuild({
      posts: {
        p1: { ownerId: BOT_ID, starterContent: showcaseContent('1001') },
        p2: { ownerId: '1001' },
      },
    });
    assert.deepEqual(
      [...(await fetchPostAuthorIds(guild, ['p1', 'p2']))],
      ['1001']
    );
  });
});

void describe('syncShowcaseWinnerRole', () => {
  void it('removes the role from previous winners before granting new winners', async () => {
    const { guild, calls } = createMockGuild({
      posts: {
        old1: { ownerId: BOT_ID, starterContent: showcaseContent('2001') },
        new1: { ownerId: BOT_ID, starterContent: showcaseContent('2002') },
      },
      members: { '2001': { hasRole: true }, '2002': { hasRole: false } },
    });

    await syncShowcaseWinnerRole(guild, ['old1'], ['new1']);

    assert.deepEqual(calls, [
      { action: 'remove', userId: '2001' },
      { action: 'add', userId: '2002' },
    ]);
  });

  void it('removes and re-grants the role for repeat winners', async () => {
    const { guild, calls } = createMockGuild({
      posts: { p1: { ownerId: '1001' } },
      members: { '1001': { hasRole: true } },
    });

    await syncShowcaseWinnerRole(guild, ['p1'], ['p1']);

    assert.deepEqual(calls, [
      { action: 'remove', userId: '1001' },
      { action: 'add', userId: '1001' },
    ]);
  });

  void it('removes the role from cached holders, including the bot', async () => {
    const { guild, calls } = createMockGuild({
      members: {
        [BOT_ID]: { hasRole: true },
        '3001': { hasRole: true },
      },
      cachedRoleHolderIds: [BOT_ID, '3001'],
    });

    await syncShowcaseWinnerRole(guild, [], []);

    assert.deepEqual(calls, [
      { action: 'remove', userId: BOT_ID },
      { action: 'remove', userId: '3001' },
    ]);
  });

  void it('does not call remove for previous winners without the role', async () => {
    const { guild, calls } = createMockGuild({
      posts: { p1: { ownerId: '1001' } },
      members: { '1001': { hasRole: false } },
    });

    await syncShowcaseWinnerRole(guild, ['p1'], []);

    assert.deepEqual(calls, []);
  });

  void it('skips winners who are no longer in the server', async () => {
    const { guild, calls } = createMockGuild({
      posts: { p1: { ownerId: '4001' }, p2: { ownerId: '1002' } },
      members: { '1002': { hasRole: false } },
    });

    await syncShowcaseWinnerRole(guild, [], ['p1', 'p2']);

    assert.deepEqual(calls, [{ action: 'add', userId: '1002' }]);
  });
});
