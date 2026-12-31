import './test-environment.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, it } from 'node:test';
import {
  MessageFlags,
  PermissionFlagsBits,
  type ChatInputCommandInteraction,
  type ButtonInteraction,
} from 'discord.js';
import { ErrorMessages } from '@/error-messages/index.js';
import { handleButtonInteraction } from '@/common/interactions/button-interaction.js';

Object.assign(process.env, {
  DATABASE_URL: 'file::memory:',
  ONBOARDING_ENABLED: 'true',
  ONBOARDING_MESSAGE_MODS_CHANNEL_ID: '101',
  ONBOARDING_GENERAL_CHANNEL_ID: '102',
  ONBOARDING_HOW_TO_GET_HELP_CHANNEL_ID: '103',
  ONBOARDING_HELP_CHANNEL_ID: '104',
  ONBOARDING_AI_CHANNEL_ID: '105',
  ONBOARDING_RULES_CHANNEL_ID: 'rules',
  ONBOARDING_BOT_COMMANDS_CHANNEL_ID: 'commands',
  ONBOARDING_LEVEL_0_ROLE_ID: 'new',
  ONBOARDING_LEVEL_1_ROLE_ID: 'agreed',
  ONBOARDING_LEVEL_2_ROLE_ID: 'regular',
  ONBOARDING_LEVEL_3_ROLE_ID: 'active',
});

const { sendRulesCommand } = await import('./send-rules.js');
const { buildAgreeMessage } = await import('./agree.js');
const { config } = await import('@/env.js');
const { prisma } = await import('@/db/prisma.js');
const userId = '123';
const where = { userId };
const progress = () => prisma.memberProgress.findUnique({ where });

before(async () => {
  const migration = readFileSync(
    'prisma/migrations/20261203173930_add_member_progress/migration.sql',
    'utf8'
  );
  await prisma.$executeRawUnsafe(migration);
});
beforeEach(async () => {
  config.onboarding.enabled = true;
  await prisma.memberProgress.deleteMany();
});
after(async () => {
  await prisma.$disconnect();
});

const createClick = () => {
  const replies: string[] = [];
  const publicMessages: string[] = [];
  const roles = new Set<string>();
  const member = {
    id: userId,
    user: { username: 'member' },
    guild: {
      roles: {
        cache: new Map(
          ['new', 'agreed', 'regular', 'active'].map((id) => [id, { id }])
        ),
      },
    },
    roles: {
      cache: roles,
      add: async ({ id }: { id: string }) => roles.add(id),
      remove: async (id: string) => roles.delete(id),
    },
    fetch: async () => member,
  };
  const interaction = {
    customId: 'onboarding:agree',
    channelId: 'rules',
    user: { id: userId, bot: false },
    guild: { members: { fetch: async () => member } },
    channel: {
      isSendable: () => true,
      send: async ({ content }: { content: string }) =>
        publicMessages.push(content),
    },
    deferReply: async ({ flags }: { flags: number }) =>
      assert.equal(flags, MessageFlags.Ephemeral),
    editReply: async (message: string) => replies.push(message),
  };
  const click = () =>
    handleButtonInteraction(interaction as unknown as ButtonInteraction);
  return { interaction, member, roles, replies, publicMessages, click };
};

void it('includes all nine rules, reporting instructions and onboarding guidance', () => {
  const { embeds } = buildAgreeMessage();
  assert.equal(embeds.length, 1);
  const embed = embeds[0].toJSON();
  assert.equal(embed.title, 'Rules');
  assert.deepEqual(embed.description?.match(/^\d+\./gm), [
    '1.',
    '2.',
    '3.',
    '4.',
    '5.',
    '6.',
    '7.',
    '8.',
    '9.',
  ]);
  assert.match(embed.description ?? '', /<#101>/);
  assert.deepEqual(
    embed.fields?.map((field) => field.name),
    ['Further Guidelines', 'Next Steps']
  );
  assert.match(embed.fields?.[0].value ?? '', /AI Answer Distributor/);
  assert.ok(
    embed.fields?.[0].value.includes(`<#${config.channelIds.showcase}>`)
  );
  assert.ok(
    embed.fields?.[0].value.includes(`<#${config.channelIds.showcaseRules}>`)
  );
  assert.match(
    embed.fields?.[1].value ?? '',
    /<#102>.*<#103>.*<#104>.*<#105>/s
  );
  assert.match(embed.footer?.text ?? '', /Agree/);
});

void it('builds the same persistent button consumed by the startup registry', () => {
  const message = buildAgreeMessage();

  assert.equal(message.components.length, 1);
  assert.equal(message.components[0].components.length, 1);
  assert.partialDeepStrictEqual(message.components[0].components[0].toJSON(), {
    custom_id: 'onboarding:agree',
    label: 'Agree',
  });
});

void it('initializes missing progress, grants cumulative roles and welcomes privately once across concurrent clicks', async () => {
  const { click, roles, replies, publicMessages } = createClick();
  await Promise.all([click(), click()]);
  assert.equal((await progress())?.level, 1);
  assert.deepEqual(roles, new Set(['new', 'agreed']));
  assert.equal(publicMessages.length, 0);
  assert.equal(replies.filter((reply) => reply.includes('Welcome')).length, 1);
  assert.equal(replies.filter((reply) => reply.includes('already')).length, 1);
});

for (const level of [1, 2, 3]) {
  void it(`restores missing level ${level} roles privately without changing progress`, async () => {
    await prisma.memberProgress.create({ data: { userId, level } });
    const { click, roles, replies, publicMessages } = createClick();
    roles.add('unrelated');
    roles.add('new');
    const original = await progress();
    await click();
    assert.deepEqual(await progress(), original);
    assert.deepEqual(
      roles,
      new Set([
        'unrelated',
        ...['new', 'agreed', 'regular', 'active'].slice(0, level + 1),
      ])
    );
    assert.equal(publicMessages.length, 0);
    assert.match(replies[0], /already/);
  });
}

void it('only restores missing roles on repeat clicks and preserves higher roles', async () => {
  const { click, roles, member, publicMessages, replies } = createClick();
  await click();
  roles.delete('agreed');
  roles.add('active');
  await click();
  assert.deepEqual(roles, new Set(['new', 'agreed', 'active']));
  member.roles.add = async () => {
    throw new Error('Unexpected role assignment');
  };
  await click();
  assert.match(replies[2], /already/);
  assert.equal(publicMessages.length, 0);
  assert.equal((await progress())?.level, 1);
});

void it('ignores disabled onboarding, other channels, bots and unknown actions', async () => {
  const { click, interaction, replies, publicMessages } = createClick();
  config.onboarding.enabled = false;
  assert.throws(buildAgreeMessage, /Onboarding channel unavailable/);
  await click();
  config.onboarding.enabled = true;
  interaction.channelId = 'other';
  await click();
  interaction.channelId = 'rules';
  interaction.user.bot = true;
  await click();
  interaction.user.bot = false;
  interaction.customId = 'onboarding:other';
  await click();
  assert.equal(await progress(), null);
  assert.deepEqual([...replies, ...publicMessages], []);
});

void it('leaves failed role assignments at level zero for retry', async () => {
  const { member, click, replies, publicMessages } = createClick();
  member.guild.roles.cache.delete('agreed');
  await click();
  assert.equal((await progress())?.level, 0);
  assert.match(replies[0], /try again/);
  assert.equal(publicMessages.length, 0);
  member.guild.roles.cache.set('agreed', { id: 'agreed' });
  await click();
  assert.equal((await progress())?.level, 1);
});

void it('restores level zero roles after a failed progress write', async () => {
  const { click, roles, replies, publicMessages } = createClick();
  await prisma.$executeRawUnsafe(
    "CREATE TRIGGER reject_update BEFORE UPDATE ON member_progress BEGIN SELECT RAISE(ABORT, 'failed'); END"
  );
  try {
    await click();
    assert.equal((await progress())?.level, 0);
    assert.deepEqual(roles, new Set(['new']));
    assert.match(replies[0], /try again/);
    assert.equal(publicMessages.length, 0);
  } finally {
    await prisma.$executeRawUnsafe('DROP TRIGGER reject_update');
  }
});

void it('welcomes first-time members only through the ephemeral reply', async () => {
  const { click, replies, publicMessages, interaction } = createClick();
  let deferredFlags = 0;
  interaction.deferReply = async ({ flags }) => {
    deferredFlags = flags;
  };
  await click();
  assert.equal(deferredFlags, MessageFlags.Ephemeral);
  assert.equal(publicMessages.length, 0);
  assert.equal(replies.length, 1);
  assert.match(replies[0], /Welcome.*\/onboarding.*<#commands>/);
});

const createRulesCommand = (ownerId = 'owner') => {
  const replies: unknown[] = [];
  const posts: ReturnType<typeof buildAgreeMessage>[] = [];
  const roles = new Set<string>();
  const channel = {
    isSendable: () => true,
    send: async (message: ReturnType<typeof buildAgreeMessage>) =>
      posts.push(message),
  };
  const interaction = {
    inCachedGuild: () => true,
    member: {
      id: userId,
      guild: { ownerId },
      roles: { cache: roles },
      permissions: { has: () => false },
    },
    guild: {
      channels: {
        fetch: async (id: string) => {
          assert.equal(id, 'rules');
          return channel;
        },
      },
    },
    deferReply: async ({ flags }: { flags: number }) =>
      assert.equal(flags, MessageFlags.Ephemeral),
    editReply: async ({
      flags,
      components,
    }: {
      flags: number;
      components: unknown[];
    }) => {
      assert.equal(flags, MessageFlags.IsComponentsV2);
      replies.push(...components);
    },
  };
  const execute = () =>
    sendRulesCommand.execute(
      interaction as unknown as ChatInputCommandInteraction
    );
  return { execute, roles, posts, replies, channel };
};

void it('restricts /send-rules at registration and denies non-staff members at runtime', async () => {
  assert.equal(
    sendRulesCommand.data.default_member_permissions,
    PermissionFlagsBits.ModerateMembers.toString()
  );
  const { execute, posts, replies } = createRulesCommand();
  await execute();
  assert.equal(posts.length, 0);
  assert.equal(replies[0], ErrorMessages.User.MissingPermissions);
});

void it('lets the server owner post the rules without a moderator role', async () => {
  const { execute, posts } = createRulesCommand(userId);
  await execute();
  assert.deepEqual(posts, [buildAgreeMessage()]);
});

void it('lets moderators post the complete agreement message in the configured rules channel', async () => {
  const { execute, roles, posts, replies } = createRulesCommand();
  roles.add('mod-role-id');
  await execute();
  assert.deepEqual(posts, [buildAgreeMessage()]);
  assert.match(JSON.stringify(replies[0]), /<#rules>/);
});

void it('blocks stale commands when disabled and reports an unavailable channel privately', async () => {
  const { execute, roles, channel, posts, replies } = createRulesCommand();
  roles.add('mod-role-id');
  config.onboarding.enabled = false;
  await execute();
  assert.match(JSON.stringify(replies[0]), /disabled/);
  config.onboarding.enabled = true;
  channel.isSendable = () => false;
  await execute();
  assert.match(JSON.stringify(replies[1]), /Could not post/);
  assert.equal(posts.length, 0);
});
