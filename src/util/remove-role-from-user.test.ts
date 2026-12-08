import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { GuildMember } from 'discord.js';
import { removeRoleFromUser } from './remove-role-from-user.js';

type MemberMockOptions = {
  heldRoleIds?: string[];
  removeError?: Error;
};

const createMember = (options: MemberMockOptions = {}) => {
  const heldRoleIds = options.heldRoleIds ?? [];
  const removed: string[] = [];
  const memberRoleCache = new Map(heldRoleIds.map((roleId) => [roleId, {}]));
  const member = {
    user: { id: 'user-id', username: 'test-user', bot: false },
    roles: {
      cache: memberRoleCache,
      remove: async (roleId: string) => {
        if (options.removeError) {
          throw options.removeError;
        }
        removed.push(roleId);
        memberRoleCache.delete(roleId);
      },
    },
  } as unknown as GuildMember;
  return { member, removed };
};

void describe('removeRoleFromUser', () => {
  void it('removes a held role', async () => {
    const { member, removed } = createMember({ heldRoleIds: ['role-id'] });

    await removeRoleFromUser(member, 'role-id');

    assert.deepEqual(removed, ['role-id']);
    assert.equal(member.roles.cache.has('role-id'), false);
  });

  void it('does nothing when the member does not hold the role', async () => {
    const { member, removed } = createMember();

    await removeRoleFromUser(member, 'role-id');

    assert.deepEqual(removed, []);
  });

  void it('wraps removal failures with role and member context', async () => {
    const { member } = createMember({
      heldRoleIds: ['role-id'],
      removeError: new Error('Missing Permissions'),
    });

    await assert.rejects(
      removeRoleFromUser(member, 'role-id'),
      /Failed to remove role "role-id" from user "test-user": Missing Permissions/
    );
  });
});
