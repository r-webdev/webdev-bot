import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, it } from 'node:test';
import { MessageFlags, type ButtonInteraction } from 'discord.js';
import { handleButtonInteraction } from '@/common/interactions/button-interaction.js';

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
  const welcomes: string[] = [];
  const roles = new Set<string>();
  const member = {
    id: userId,
    user: { username: 'member' },
    guild: {
      roles: { cache: new Map(['new', 'agreed'].map((id) => [id, { id }])) },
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
      send: async ({ content }: { content: string }) => welcomes.push(content),
    },
    deferReply: async ({ flags }: { flags: number }) =>
      assert.equal(flags, MessageFlags.Ephemeral),
    editReply: async (message: string) => replies.push(message),
  };
  const click = () =>
    handleButtonInteraction(interaction as unknown as ButtonInteraction);
  return { interaction, member, roles, replies, welcomes, click };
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

void it('initializes missing progress, grants cumulative roles and welcomes once across concurrent clicks', async () => {
  const { click, roles, replies, welcomes } = createClick();
  await Promise.all([click(), click()]);
  assert.equal((await progress())?.level, 1);
  assert.deepEqual(roles, new Set(['new', 'agreed']));
  assert.equal(welcomes.length, 1);
  assert.match(welcomes[0], /<@123>.*\/onboarding.*<#commands>/);
  assert.equal(replies.filter((reply) => reply.includes('already')).length, 1);
});

for (const level of [1, 2, 3]) {
  void it(`leaves level ${level} unchanged and replies privately`, async () => {
    await prisma.memberProgress.create({ data: { userId, level } });
    const { click, roles, replies, welcomes } = createClick();
    await click();
    assert.equal((await progress())?.level, level);
    assert.equal(roles.size, 0);
    assert.equal(welcomes.length, 0);
    assert.match(replies[0], /already/);
  });
}

void it('ignores disabled onboarding, other channels, bots and unknown actions', async () => {
  const { click, interaction, replies, welcomes } = createClick();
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
  assert.deepEqual([...replies, ...welcomes], []);
});

void it('leaves failed role assignments at level zero for retry', async () => {
  const { member, click, replies, welcomes } = createClick();
  member.guild.roles.cache.delete('agreed');
  await click();
  assert.equal((await progress())?.level, 0);
  assert.match(replies[0], /try again/);
  assert.equal(welcomes.length, 0);
  member.guild.roles.cache.set('agreed', { id: 'agreed' });
  await click();
  assert.equal((await progress())?.level, 1);
});

void it('restores level zero roles after a failed progress write', async () => {
  const { click, roles, replies, welcomes } = createClick();
  await prisma.$executeRawUnsafe(
    "CREATE TRIGGER reject_update BEFORE UPDATE ON member_progress BEGIN SELECT RAISE(ABORT, 'failed'); END"
  );
  try {
    await click();
    assert.equal((await progress())?.level, 0);
    assert.deepEqual(roles, new Set(['new']));
    assert.match(replies[0], /try again/);
    assert.equal(welcomes.length, 0);
  } finally {
    await prisma.$executeRawUnsafe('DROP TRIGGER reject_update');
  }
});

void it('keeps the promotion and sends instructions privately if posting fails', async () => {
  const { interaction, click, replies } = createClick();
  interaction.channel.send = async () => {
    throw new Error('Cannot post');
  };
  await click();
  assert.equal((await progress())?.level, 1);
  assert.match(replies[0], /\/onboarding.*<#commands>/);
});
