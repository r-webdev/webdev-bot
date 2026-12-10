import assert from 'node:assert';
import { describe, it } from 'node:test';
import { Collection, type Message, type PartialMessage } from 'discord.js';
import { hasAppendedAttachments } from './detectors.js';

const makeMessage = (attachmentIds: string[], partial = false) =>
  ({
    partial,
    attachments: new Collection(
      attachmentIds.map((id) => [id, { id }] as const)
    ),
  }) as unknown as Message & PartialMessage;

void describe('spam-detection/detectors.ts', () => {
  void describe('hasAppendedAttachments', () => {
    void it('should detect a newly added attachment', () => {
      assert.strictEqual(
        hasAppendedAttachments(makeMessage(['1']), makeMessage([])),
        true
      );
    });

    void it('should detect an attachment added alongside existing ones', () => {
      assert.strictEqual(
        hasAppendedAttachments(makeMessage(['1', '2']), makeMessage(['1'])),
        true
      );
    });

    void it('should ignore unchanged attachments', () => {
      assert.strictEqual(
        hasAppendedAttachments(makeMessage(['1']), makeMessage(['1'])),
        false
      );
    });

    void it('should detect an attachment swapped for another', () => {
      assert.strictEqual(
        hasAppendedAttachments(makeMessage(['2']), makeMessage(['1'])),
        true
      );
    });

    void it('should detect an attachment swapped in while another is removed', () => {
      assert.strictEqual(
        hasAppendedAttachments(makeMessage(['3']), makeMessage(['1', '2'])),
        true
      );
    });

    void it('should ignore removed attachments', () => {
      assert.strictEqual(
        hasAppendedAttachments(makeMessage(['1']), makeMessage(['1', '2'])),
        false
      );
    });

    void it('should ignore partial old messages', () => {
      assert.strictEqual(
        hasAppendedAttachments(makeMessage(['1']), makeMessage([], true)),
        false
      );
    });
  });
});
