import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { HOUR, MINUTE } from '@/constants/time.js';
import {
  buildDeletedMessagesDescription,
  checkCanRepel,
  checkCanRepelTarget,
  DEFAULT_TIMEOUT_DURATION_MS,
  type DeletedMessageSnapshot,
  formatAttachmentNote,
  formatDeletedMessageLine,
  isTimedOut,
  isWithinLookback,
  MAX_LOGGED_MESSAGES,
  resolveTimeoutDuration,
} from './util.js';

const snapshot = (
  overrides: Partial<DeletedMessageSnapshot> = {}
): DeletedMessageSnapshot => ({
  channelId: '100',
  content: 'hello',
  createdTimestamp: 1_700_000_000_000,
  attachmentCount: 0,
  ...overrides,
});

void describe('repel/util', () => {
  void describe('resolveTimeoutDuration', () => {
    void it('falls back to the default when no value is given', () => {
      assert.equal(resolveTimeoutDuration(null), DEFAULT_TIMEOUT_DURATION_MS);
    });

    void it('converts the chosen hours to milliseconds', () => {
      assert.equal(resolveTimeoutDuration(2), 2 * HOUR);
    });

    void it('treats an explicit 0 as no timeout rather than the default', () => {
      assert.equal(resolveTimeoutDuration(0), 0);
    });
  });

  void describe('isWithinLookback', () => {
    const latest = 1_000_000;

    void it('includes a message inside the window', () => {
      assert.equal(
        isWithinLookback(latest, latest - 5 * MINUTE, 10 * MINUTE),
        true
      );
    });

    void it('excludes a message exactly at the window edge', () => {
      assert.equal(
        isWithinLookback(latest, latest - 10 * MINUTE, 10 * MINUTE),
        false
      );
    });

    void it('excludes a message older than the window', () => {
      assert.equal(
        isWithinLookback(latest, latest - 20 * MINUTE, 10 * MINUTE),
        false
      );
    });

    void it('includes the latest message itself', () => {
      assert.equal(isWithinLookback(latest, latest, 10 * MINUTE), true);
    });
  });

  void describe('isTimedOut', () => {
    const now = 1_000;

    void it('is false when there is no timeout timestamp', () => {
      assert.equal(isTimedOut(null, now), false);
    });

    void it('is false when the timestamp is zero', () => {
      assert.equal(isTimedOut(0, now), false);
    });

    void it('is true when the timeout expires in the future', () => {
      assert.equal(isTimedOut(now + 1, now), true);
    });

    void it('is false when the timeout has already expired', () => {
      assert.equal(isTimedOut(now - 1, now), false);
    });
  });

  void describe('checkCanRepel', () => {
    void it('denies a user with neither the permission nor the role', () => {
      const result = checkCanRepel({
        hasModeratePermission: false,
        hasRepelRole: false,
      });
      assert.equal(result.ok, false);
      assert.equal(
        result.message,
        'You do not have permission to use this command.'
      );
    });

    void it('allows a user with the moderate permission', () => {
      assert.deepEqual(
        checkCanRepel({ hasModeratePermission: true, hasRepelRole: false }),
        { ok: true }
      );
    });

    void it('allows a user with the repel role', () => {
      assert.deepEqual(
        checkCanRepel({ hasModeratePermission: false, hasRepelRole: true }),
        { ok: true }
      );
    });
  });

  void describe('checkCanRepelTarget', () => {
    const base = {
      isBot: false,
      targetId: 'target',
      commandUserId: 'mod',
      guildOwnerId: 'owner',
      targetRolePosition: 1,
      commandUserRolePosition: 5,
      botRolePosition: 5,
    };

    void it('allows repelling a normal, lower-ranked member', () => {
      assert.deepEqual(checkCanRepelTarget(base), { ok: true });
    });

    void it('rejects a bot target', () => {
      const result = checkCanRepelTarget({ ...base, isBot: true });
      assert.equal(result.message, 'You cannot repel a bot.');
    });

    void it('rejects repelling yourself', () => {
      const result = checkCanRepelTarget({ ...base, targetId: 'mod' });
      assert.equal(result.message, 'You cannot repel yourself.');
    });

    void it('rejects repelling the server owner', () => {
      const result = checkCanRepelTarget({ ...base, targetId: 'owner' });
      assert.equal(result.message, 'You cannot repel the server owner.');
    });

    void it('rejects a target ranked at or above the moderator', () => {
      const result = checkCanRepelTarget({ ...base, targetRolePosition: 5 });
      assert.equal(
        result.message,
        'You cannot repel this user due to role hierarchy.'
      );
    });

    void it('rejects a target the bot cannot act on', () => {
      const result = checkCanRepelTarget({
        ...base,
        commandUserRolePosition: 10,
        targetRolePosition: 6,
        botRolePosition: 5,
      });
      assert.equal(
        result.message,
        'I cannot repel this user due to role hierarchy.'
      );
    });
  });

  void describe('formatAttachmentNote', () => {
    void it('is empty when there are no attachments', () => {
      assert.equal(formatAttachmentNote(0), '');
    });

    void it('uses the singular form for one attachment', () => {
      assert.equal(formatAttachmentNote(1), ' [1 attachment]');
    });

    void it('uses the plural form for multiple attachments', () => {
      assert.equal(formatAttachmentNote(3), ' [3 attachments]');
    });
  });

  void describe('formatDeletedMessageLine', () => {
    void it('renders channel mention and content', () => {
      const line = formatDeletedMessageLine(
        snapshot({ channelId: '42', content: 'spam' })
      );
      assert.equal(line.includes('<#42>'), true);
      assert.equal(line.endsWith(': spam'), true);
    });

    void it('collapses newlines so a message stays on one line', () => {
      const line = formatDeletedMessageLine(
        snapshot({ content: 'line1\n\nline2\nline3' })
      );
      assert.equal(line.includes('line1 line2 line3'), true);
      assert.equal(line.includes('\n'), false);
    });

    void it('shows a placeholder when there is no text content', () => {
      const line = formatDeletedMessageLine(snapshot({ content: '' }));
      assert.equal(line.endsWith('(no text content)'), true);
    });

    void it('appends an attachment note', () => {
      const line = formatDeletedMessageLine(
        snapshot({ content: 'x', attachmentCount: 2 })
      );
      assert.equal(line.endsWith('x [2 attachments]'), true);
    });

    void it('clamps very long content', () => {
      const line = formatDeletedMessageLine(
        snapshot({ content: 'a'.repeat(500) })
      );
      assert.equal(line.includes('...'), true);
      assert.equal(line.includes('a'.repeat(500)), false);
    });
  });

  void describe('buildDeletedMessagesDescription', () => {
    void it('shows a placeholder when nothing was deleted', () => {
      assert.equal(buildDeletedMessagesDescription([]), 'No messages deleted.');
    });

    void it('lists every message when at or under the cap', () => {
      const messages = [
        snapshot({ content: 'first', createdTimestamp: 1 }),
        snapshot({ content: 'second', createdTimestamp: 2 }),
      ];
      const description = buildDeletedMessagesDescription(messages);
      assert.equal(description.split('\n').length, 2);
      assert.equal(description.includes('first'), true);
      assert.equal(description.includes('second'), true);
      assert.equal(description.includes('Showing latest'), false);
    });

    void it('orders messages oldest-to-newest by timestamp', () => {
      const description = buildDeletedMessagesDescription([
        snapshot({ content: 'newer', createdTimestamp: 20 }),
        snapshot({ content: 'older', createdTimestamp: 10 }),
      ]);
      assert.equal(
        description.indexOf('older') < description.indexOf('newer'),
        true
      );
    });

    void it('keeps only the latest messages and notes the omitted count', () => {
      const total = MAX_LOGGED_MESSAGES + 2;
      const messages = Array.from({ length: total }, (_, index) =>
        snapshot({ content: `msg-${index}`, createdTimestamp: index + 1 })
      );

      const description = buildDeletedMessagesDescription(messages);
      const lines = description.split('\n');

      assert.equal(lines.length, MAX_LOGGED_MESSAGES + 1);
      assert.equal(
        lines.at(-1),
        `Showing latest ${MAX_LOGGED_MESSAGES} of ${total} deleted messages.`
      );
      // The two oldest messages are dropped.
      assert.equal(description.includes('msg-0'), false);
      assert.equal(description.includes('msg-1'), false);
      assert.equal(description.includes(`msg-${total - 1}`), true);
    });
  });
});
