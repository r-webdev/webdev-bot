import './test-environment.js';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { GuildMember, User } from 'discord.js';

const { isExemptFromDormancy, isExemptFromLevels } =
  await import('./exemptions.js');

const moderatorRoleId = 'mod-role-id';

const asUser = (bot: boolean): User => ({ bot }) as User;

type MemberOptions = {
  bot?: boolean;
  heldRoleIds?: string[];
  hasModerateMembers?: boolean;
  isOwner?: boolean;
};

const asMember = (options: MemberOptions = {}): GuildMember => {
  const memberRoleCache = new Map(
    (options.heldRoleIds ?? []).map((roleId) => [roleId, { id: roleId }])
  );
  return {
    id: 'user-id',
    user: { bot: options.bot ?? false },
    guild: {
      ownerId: options.isOwner === true ? 'user-id' : 'owner-id',
      roles: {
        cache: new Map([[moderatorRoleId, { id: moderatorRoleId }]]),
      },
    },
    roles: {
      cache: memberRoleCache,
    },
    permissions: {
      has: () => options.hasModerateMembers ?? false,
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
    assert.equal(isExemptFromDormancy(asMember({ bot: true })), true);
  });

  void it('is true for members holding a moderator role', () => {
    assert.equal(
      isExemptFromDormancy(asMember({ heldRoleIds: [moderatorRoleId] })),
      true
    );
  });

  void it('is true for members with the ModerateMembers permission', () => {
    assert.equal(
      isExemptFromDormancy(asMember({ hasModerateMembers: true })),
      true
    );
  });

  void it('is false for the server owner, who is not a moderator', () => {
    assert.equal(
      isExemptFromDormancy(
        asMember({ heldRoleIds: [moderatorRoleId], isOwner: true })
      ),
      false
    );
  });

  void it('is false for plain members without moderator roles or permissions', () => {
    assert.equal(isExemptFromDormancy(asMember()), false);
  });
});
