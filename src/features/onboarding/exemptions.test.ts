import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { GuildMember, User } from 'discord.js';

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
  'ONBOARDING_LEVEL_0_ROLE_ID',
  'ONBOARDING_LEVEL_1_ROLE_ID',
  'ONBOARDING_LEVEL_2_ROLE_ID',
  'ONBOARDING_LEVEL_3_ROLE_ID',
];
for (const envVar of requiredEnvVars) {
  process.env[envVar] = 'test-value';
}
process.env.MODERATORS_ROLE_IDS = 'mod-role-id';

const { isExemptFromDormancy, isExemptFromLevels } =
  await import('./exemptions.js');

const moderatorRoleId = 'mod-role-id';
const moderatorRolePosition = 10;

const asUser = (bot: boolean): User => ({ bot }) as User;

const asMember = (bot: boolean, highestRolePosition: number): GuildMember => {
  return {
    user: { bot },
    guild: {
      roles: {
        cache: new Map([
          [
            moderatorRoleId,
            { id: moderatorRoleId, position: moderatorRolePosition },
          ],
        ]),
      },
    },
    roles: {
      cache: new Map(),
      highest: { position: highestRolePosition },
    },
  } as unknown as GuildMember;
};

void describe('isExemptFromLevels', () => {
  void it('is true for bots', () => {
    assert.equal(isExemptFromLevels(asUser(true)), true);
  });

  void it('is false for humans', () => {
    assert.equal(isExemptFromLevels(asUser(false)), false);
  });
});

void describe('isExemptFromDormancy', () => {
  void it('is true for bots even without moderator roles', () => {
    assert.equal(isExemptFromDormancy(asMember(true, 1)), true);
  });

  void it('is true for moderators at or above the lowest moderator role', () => {
    assert.equal(
      isExemptFromDormancy(asMember(false, moderatorRolePosition)),
      true
    );
    assert.equal(
      isExemptFromDormancy(asMember(false, moderatorRolePosition + 5)),
      true
    );
  });

  void it('is false for plain members below the lowest moderator role', () => {
    assert.equal(
      isExemptFromDormancy(asMember(false, moderatorRolePosition - 1)),
      false
    );
  });
});
