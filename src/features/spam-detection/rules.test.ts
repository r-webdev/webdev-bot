import assert from 'node:assert';
import { describe, it } from 'node:test';
import { Collection, type Message } from 'discord.js';
import { HOUR, MINUTE } from '../../constants/time.js';
import type { MessageEditRule } from './rules-config.js';
import { checkRule } from './rules.js';

const startTime = Date.now();

const rule: MessageEditRule = {
  type: 'messageEdit',
  isBrokenBy: () => true,
  action: async () => {},
  maxMessageAge: 1 * HOUR,
};

const makeMessage = (createdTimestamp: number) =>
  ({
    partial: false,
    createdTimestamp,
    attachments: new Collection(),
  }) as unknown as Message;

void describe('spam-detection/rules.ts', () => {
  void describe('checkRule messageEdit', () => {
    void it('should fire on an edit to a message younger than maxMessageAge', () => {
      const message = makeMessage(startTime - 5 * MINUTE);
      const result = checkRule({
        newMessage: message,
        oldMessage: message,
        rule,
        startTime,
        userMessages: [],
      });

      assert.strictEqual(result.broken, true);
      assert.deepStrictEqual(result.messages, [message]);
    });

    void it('should ignore an edit to a message older than maxMessageAge', () => {
      const message = makeMessage(startTime - 2 * HOUR);
      const result = checkRule({
        newMessage: message,
        oldMessage: message,
        rule,
        startTime,
        userMessages: [],
      });

      assert.strictEqual(result.broken, false);
      assert.deepStrictEqual(result.messages, []);
    });

    void it('should ignore events without an old message', () => {
      const result = checkRule({
        newMessage: makeMessage(startTime),
        rule,
        startTime,
        userMessages: [],
      });

      assert.strictEqual(result.broken, false);
    });
  });
});
