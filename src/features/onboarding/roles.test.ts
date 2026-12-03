import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { GuildMember, Role } from 'discord.js';
import { Level } from './constants.js';

// env.ts exits the process when a required variable is missing, so set them
// before importing modules that read config. loadEnvFile only fills in
// variables that are not already set, so these values win over .env files.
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
];
for (const envVar of requiredEnvVars) {
  process.env[envVar] = 'test-value';
}

const levelRoleIds = {
  level0: 'level-0-role-id',
  level1: 'level-1-role-id',
  level2: 'level-2-role-id',
  level3: 'level-3-role-id',
} as const;
const orderedLevelRoleIds = [
  levelRoleIds.level0,
  levelRoleIds.level1,
  levelRoleIds.level2,
  levelRoleIds.level3,
];

process.env.ONBOARDING_LEVEL_0_ROLE_ID = levelRoleIds.level0;
process.env.ONBOARDING_LEVEL_1_ROLE_ID = levelRoleIds.level1;
process.env.ONBOARDING_LEVEL_2_ROLE_ID = levelRoleIds.level2;
process.env.ONBOARDING_LEVEL_3_ROLE_ID = levelRoleIds.level3;

const { config } = await import('@/env.js');
const { applyLevelRoles } = await import('./roles.js');

type MemberMockOptions = {
  heldRoleIds?: string[];
  guildRoleIds?: string[];
  removeError?: Error;
};

const createMember = (options: MemberMockOptions = {}) => {
  const heldRoleIds = options.heldRoleIds ?? [];
  const guildRoleIds = options.guildRoleIds ?? orderedLevelRoleIds;
  const added: string[] = [];
  const removed: string[] = [];
  const memberRoleCache = new Map<string, Role>();
  for (const roleId of heldRoleIds) {
    memberRoleCache.set(roleId, { id: roleId } as Role);
  }
  const member = {
    user: { id: 'user-id', username: 'test-user', bot: false },
    guild: {
      name: 'Test Guild',
      roles: {
        cache: new Map(
          guildRoleIds.map((roleId) => {
            return [roleId, { id: roleId, name: `Role ${roleId}` } as Role];
          })
        ),
      },
    },
    roles: {
      cache: memberRoleCache,
      add: async (role: Role) => {
        added.push(role.id);
        memberRoleCache.set(role.id, role);
      },
      remove: async (roleId: string) => {
        if (options.removeError) {
          throw options.removeError;
        }
        removed.push(roleId);
        memberRoleCache.delete(roleId);
      },
    },
  } as unknown as GuildMember;
  return { member, added, removed };
};

void describe('applyLevelRoles', () => {
  void it('adds exactly the roles for levels 0 to target when the member has none', async () => {
    const { member, added, removed } = createMember();

    await applyLevelRoles(member, Level.Regular);

    assert.deepEqual(added, orderedLevelRoleIds.slice(0, 3));
    assert.deepEqual(removed, []);
  });

  void it('only adds the missing roles within the target range', async () => {
    const { member, added, removed } = createMember({
      heldRoleIds: [levelRoleIds.level0],
    });

    await applyLevelRoles(member, Level.Regular);

    assert.deepEqual(added, [levelRoleIds.level1, levelRoleIds.level2]);
    assert.deepEqual(removed, []);
  });

  void it('removes the roles above the target that the member holds', async () => {
    const { member, added, removed } = createMember({
      heldRoleIds: orderedLevelRoleIds,
    });

    await applyLevelRoles(member, Level.AgreedToRules);

    assert.deepEqual(added, []);
    assert.deepEqual(removed, [levelRoleIds.level2, levelRoleIds.level3]);
  });

  void it('only removes roles above the target that are actually held', async () => {
    const { member, removed } = createMember({
      heldRoleIds: [
        levelRoleIds.level0,
        levelRoleIds.level1,
        levelRoleIds.level3,
      ],
    });

    await applyLevelRoles(member, Level.AgreedToRules);

    assert.deepEqual(removed, [levelRoleIds.level3]);
  });

  void it('applies level 0 by adding only the level 0 role and removing all higher roles', async () => {
    const { member, added, removed } = createMember({
      heldRoleIds: orderedLevelRoleIds,
    });

    await applyLevelRoles(member, Level.NewJoiner);

    assert.deepEqual(added, []);
    assert.deepEqual(removed, orderedLevelRoleIds.slice(1));
  });

  void it('changes nothing when the same level is applied twice (idempotent)', async () => {
    const { member, added, removed } = createMember();

    await applyLevelRoles(member, Level.Regular);
    assert.deepEqual(added, orderedLevelRoleIds.slice(0, 3));
    added.length = 0;
    removed.length = 0;

    await applyLevelRoles(member, Level.Regular);

    assert.deepEqual(added, []);
    assert.deepEqual(removed, []);
  });

  void it('throws when a configured role is not found in the guild', async () => {
    const { member } = createMember({
      guildRoleIds: orderedLevelRoleIds.slice(0, 3),
    });

    await assert.rejects(
      applyLevelRoles(member, Level.HighlyActive),
      new RegExp(`Level role ${levelRoleIds.level3} not found in guild`)
    );
  });

  void it('throws when the level role IDs are not fully configured', async () => {
    const { member } = createMember();
    const originalRoleId = config.onboarding.roleIds.level2;
    config.onboarding.roleIds.level2 = undefined;
    try {
      await assert.rejects(
        applyLevelRoles(member, Level.NewJoiner),
        /not fully configured/
      );
    } finally {
      config.onboarding.roleIds.level2 = originalRoleId;
    }
  });

  void it('wraps role removal failures with role and member context', async () => {
    const { member } = createMember({
      heldRoleIds: orderedLevelRoleIds,
      removeError: new Error('Missing Permissions'),
    });

    await assert.rejects(
      applyLevelRoles(member, Level.NewJoiner),
      new RegExp(
        `Failed to remove role "${levelRoleIds.level1}" from user "test-user": Missing Permissions`
      )
    );
  });
});
