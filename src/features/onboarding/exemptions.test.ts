import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { GuildMember, User } from 'discord.js';
import { isExemptFromDormancy, isExemptFromLevels } from './exemptions.js';

const asUser = (bot: boolean): User => ({ bot }) as User;

const asMember = (bot: boolean, heldRoleIds: string[] = []): GuildMember => {
  return {
    user: { bot },
    roles: { cache: new Map(heldRoleIds.map((roleId) => [roleId, {}])) },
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
  const moderatorRoleIds = ['mod-role-id'];

  void it('is true for bots even without moderator roles', () => {
    assert.equal(isExemptFromDormancy(asMember(true), moderatorRoleIds), true);
  });

  void it('is true for members holding a moderator role', () => {
    assert.equal(
      isExemptFromDormancy(asMember(false, ['mod-role-id']), moderatorRoleIds),
      true
    );
  });

  void it('is false for plain members', () => {
    assert.equal(
      isExemptFromDormancy(
        asMember(false, ['some-other-role']),
        moderatorRoleIds
      ),
      false
    );
  });

  void it('is false for plain members when no moderator roles are configured', () => {
    assert.equal(isExemptFromDormancy(asMember(false), []), false);
  });
});
