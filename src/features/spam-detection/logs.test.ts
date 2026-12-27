import assert from 'node:assert';
import { describe, it } from 'node:test';
import {
  APICollapsibleComponent,
  AttachmentBuilder,
  channelLink,
  Collection,
  ComponentType,
  type Message,
} from 'discord.js';
import { HOUR } from '../../constants/time.js';
import {
  getAuthor,
  getChannels,
  makeActionsTakenComponent,
  makeAffectedChannelsComponent,
  makeFlaggedMessagesComponents,
  makeHeaderComponent,
  makeLogMessageTitleAndContent,
  type LogFunctionOptions,
} from './logs.js';
import type {
  ContentBasedRule,
  CrossChannelRule,
  FrequencyBasedRule,
  MessageEditRule,
} from './rules-config.js';

const options = {
  rule: {
    type: 'contentBased',
    isBrokenBy: () => true,
    action: async () => {},
  },
  messages: [
    {
      content: 'This message contains a banned tag',
      channelId: '123',
      author: { id: '1' },
      attachments: new Collection(),
    },
  ] as Message[],
  deletedMessagesCount: 1,
  attachments: [],
  reason: 'Contains banned tag',
  muteDuration: 1 * HOUR,
} satisfies LogFunctionOptions<ContentBasedRule>;

const crossChannelOptions = {
  rule: {
    type: 'crossChannel',
    isBrokenBy: () => true,
    logType: 'crossPost',
    timeframe: 15_000,
    channelCount: 3,
    action: async () => {},
  },
  messages: [
    {
      content: 'Repeated message',
      channelId: '123',
      author: { id: '1' },
      attachments: { size: 0 },
    },
    {
      content: 'Repeated message',
      channelId: '456',
      author: { id: '1' },
      attachments: { size: 0 },
    },
    {
      content: 'Repeated message',
      channelId: '789',
      author: { id: '1' },
      attachments: { size: 0 },
    },
  ] as Message[],
  deletedMessagesCount: 3,
  attachments: [],
  reason: 'Cross-posting',
} satisfies LogFunctionOptions<CrossChannelRule>;

const messageEditOptions = {
  rule: {
    type: 'messageEdit',
    isBrokenBy: () => true,
    maxMessageAge: 1 * HOUR,
    action: async () => {},
  },
  messages: [
    {
      content: 'Edited message',
      channelId: '123',
      author: { id: '1' },
      attachments: new Collection([
        ['1', { name: 'first.png' }],
        ['2', { name: 'second.png' }],
      ]),
    },
  ] as unknown as Message[],
  deletedMessagesCount: 1,
  attachments: [],
  reason: 'Illegal Message Edit',
} satisfies LogFunctionOptions<MessageEditRule>;

const avatarAuthor = {
  id: '1',
  displayAvatarURL: () => 'https://cdn.example.com/avatar.png',
};

const withAvatarAuthor = <T extends { messages: Message[] }>(fixture: T) => ({
  ...fixture,
  messages: [{ author: avatarAuthor }] as Message[],
});

const frequencyBasedOptions = {
  rule: {
    type: 'frequencyBased',
    isBrokenBy: () => true,
    timeframe: 10_000,
    frequency: 5,
    action: async () => {},
  },
  messages: [
    {
      content: 'Spam message',
      channelId: '123',
      author: { id: '1' },
      attachments: new Collection(),
    },
  ] as Message[],
  attachments: [],
  deletedMessagesCount: 5,
  reason: 'Too many messages',
} satisfies LogFunctionOptions<FrequencyBasedRule>;

const multipleFlaggedMessagesOptions = {
  ...options,
  messages: [
    {
      content: 'First flagged message',
      channelId: '123',
      author: { id: '1' },
      attachments: new Collection(),
    },
    {
      content: 'Second flagged message',
      channelId: '123',
      author: { id: '1' },
    },
  ] as Message[],
} satisfies LogFunctionOptions<ContentBasedRule>;

const imageAttachmentOptions = {
  ...options,
  attachments: [
    new AttachmentBuilder(Buffer.from(''), { name: 'image.png' }),
    new AttachmentBuilder(Buffer.from(''), { name: 'notes.txt' }),
  ],
} satisfies LogFunctionOptions<ContentBasedRule>;

const makeFlaggedMessages = (count: number) =>
  Array.from({ length: count }, (_, index) => ({
    content: `Flagged message ${index + 1}`,
    channelId: '123',
    author: { id: '1' },
    attachments: new Collection(),
  })) as unknown as Message[];

void describe('spam-detection/logs -> makeLogMessageTitleAndContent', () => {
  void it('should bold the title followed by the content', () => {
    assert.strictEqual(
      makeLogMessageTitleAndContent('Rule Broken:', 'Contains banned tag'),
      '**Rule Broken:** Contains banned tag'
    );
  });
});

void describe('spam-detection/logs -> getAuthor', () => {
  void it('should return the author of the first message', () => {
    const messages = [
      { author: { id: '1' } },
      { author: { id: '2' } },
    ] as Message[];

    assert.strictEqual(getAuthor(messages), messages[0].author);
  });
});

void describe('spam-detection/logs -> getChannels', () => {
  void it('should return unique channel links in order of appearance', () => {
    const messages = [
      { channelId: '123' },
      { channelId: '456' },
      { channelId: '123' },
    ] as Message[];

    assert.deepStrictEqual(getChannels(messages), [
      channelLink('123'),
      channelLink('456'),
    ]);
  });
});

void describe('spam-detection/logs -> makeHeaderComponent', () => {
  void it('should describe a content-based rule breach', () => {
    const content = JSON.stringify(
      makeHeaderComponent(withAvatarAuthor(options))
    );

    assert(content.includes('**Rule Broken:** Contains banned tag'));
    assert(content.includes('**User:** <@1>'));
    assert(content.includes('https://cdn.example.com/avatar.png'));
    assert(!content.includes('Posted in'));
    assert(!content.includes('Sent '));
  });

  void it('should describe a cross-channel rule breach', () => {
    const content = JSON.stringify(
      makeHeaderComponent(withAvatarAuthor(crossChannelOptions))
    );

    assert(content.includes('Posted in **3** channels within'));
    assert(content.includes('15 seconds'));
  });

  void it('should describe a frequency-based rule breach', () => {
    const content = JSON.stringify(
      makeHeaderComponent(withAvatarAuthor(frequencyBasedOptions))
    );

    assert(content.includes('Sent **5** messages within **10 seconds**'));
  });
});

void describe('spam-detection/logs -> makeFlaggedMessagesComponents', () => {
  void it('should show a single flagged message with a separator', async () => {
    const { flaggedMessagesComponents, files } =
      await makeFlaggedMessagesComponents(options);
    const content = JSON.stringify(flaggedMessagesComponents);

    assert.strictEqual(flaggedMessagesComponents.length, 2);
    assert(content.includes('Flagged Message:'));
    assert(content.includes('This message contains a banned tag'));
    assert.deepStrictEqual(files, []);
  });

  void it('should show only the first flagged message for a cross-channel rule', async () => {
    const { flaggedMessagesComponents } =
      await makeFlaggedMessagesComponents(crossChannelOptions);
    const content = JSON.stringify(flaggedMessagesComponents);

    assert.strictEqual(flaggedMessagesComponents.length, 1);
    assert(content.includes('Flagged Message:'));
    assert(content.includes('Repeated message'));
    assert(!content.includes('Flagged messages'));
  });

  void it('should collapse multiple flagged messages', async () => {
    const { flaggedMessagesComponents } = await makeFlaggedMessagesComponents(
      multipleFlaggedMessagesOptions
    );

    const collapsible = flaggedMessagesComponents[0] as APICollapsibleComponent;
    const collapsibleItem = collapsible.items[0];

    assert.strictEqual(flaggedMessagesComponents.length, 1);
    assert.strictEqual(collapsible.type, ComponentType.Collapsible);
    assert.strictEqual(collapsibleItem.label, 'Flagged Messages');
    assert.strictEqual(collapsibleItem.description, '2 messages');
    assert.strictEqual(collapsibleItem.components.length, 3);
    assert.strictEqual(
      collapsibleItem.components[0].type,
      ComponentType.TextDisplay
    );
    assert.strictEqual(
      collapsibleItem.components[0].content,
      'First flagged message'
    );
    assert.strictEqual(
      collapsibleItem.components[1].type,
      ComponentType.Separator
    );
    assert.strictEqual(
      collapsibleItem.components[2].type,
      ComponentType.TextDisplay
    );
    assert.strictEqual(
      collapsibleItem.components[2].content,
      'Second flagged message'
    );
  });

  void it('should render the correct number of separators', async () => {
    const { flaggedMessagesComponents } = await makeFlaggedMessagesComponents({
      ...multipleFlaggedMessagesOptions,
      messages: makeFlaggedMessages(4),
    });

    const collapsible = flaggedMessagesComponents[0] as APICollapsibleComponent;
    const collapsibleItem = collapsible.items[0];
    const separators = collapsibleItem.components.filter(
      (component) => component.type === ComponentType.Separator
    );
    assert.strictEqual(separators.length, 3);
  });

  void it('should attach only image files to a media gallery', async () => {
    const { flaggedMessagesComponents, files } =
      await makeFlaggedMessagesComponents(imageAttachmentOptions);
    const content = JSON.stringify(flaggedMessagesComponents);

    assert.strictEqual(flaggedMessagesComponents.length, 3);
    assert(content.includes('attachment://image.png'));
    assert(!content.includes('notes.txt'));
    assert.deepStrictEqual(
      files.map((file) => file.name),
      ['image.png']
    );
  });

  void it('should bold the flagged message title on its own line', async () => {
    const { flaggedMessagesComponents } =
      await makeFlaggedMessagesComponents(options);
    const content = JSON.stringify(flaggedMessagesComponents);
    const expectedContent =
      '**Flagged Message:** \nThis message contains a banned tag';

    assert(content.includes(`"content":${JSON.stringify(expectedContent)}`));
  });

  void it('should clamp a long single flagged message', async () => {
    const { flaggedMessagesComponents } = await makeFlaggedMessagesComponents({
      ...options,
      messages: [
        {
          content: 'a'.repeat(4000),
          channelId: '123',
          author: { id: '1' },
          attachments: new Collection(),
        },
      ] as Message[],
    });
    const content = JSON.stringify(flaggedMessagesComponents);

    assert(content.includes(`${'a'.repeat(997)}...`));
    assert(!content.includes('a'.repeat(998)));
  });

  void it('should show a placeholder and attachment names for a message without text', async () => {
    const { flaggedMessagesComponents } = await makeFlaggedMessagesComponents({
      ...options,
      messages: [
        {
          content: '',
          channelId: '123',
          author: { id: '1' },
          attachments: new Collection([['1', { name: 'archive.zip' }]]),
        },
      ] as unknown as Message[],
    });
    const content = JSON.stringify(flaggedMessagesComponents);

    assert(content.includes('[No Text Content]'));
    assert(content.includes('**Attachments:** archive.zip'));
  });

  void it('should show only the first five collapsed messages', async () => {
    const { flaggedMessagesComponents } = await makeFlaggedMessagesComponents({
      ...options,
      messages: makeFlaggedMessages(8),
    });
    const content = JSON.stringify(flaggedMessagesComponents);

    assert(content.includes('8 messages'));
    assert(content.includes('Flagged message 5'));
    assert(!content.includes('Flagged message 6'));
    assert(content.includes('...and 3 more'));
  });
});

void describe('spam-detection/logs -> makeActionsTakenComponent', () => {
  void it('should report that no actions were taken', () => {
    const content = JSON.stringify(
      makeActionsTakenComponent({
        ...options,
        deletedMessagesCount: 0,
        muteDuration: undefined,
      })
    );

    assert(content.includes('No actions were taken.'));
  });

  void it('should report deleted messages in singular form', () => {
    const content = JSON.stringify(
      makeActionsTakenComponent({ ...options, muteDuration: undefined })
    );

    assert(content.includes('Deleted 1 message'));
    assert(!content.includes('Deleted 1 messages'));
  });

  void it('should report deleted messages in plural form and the mute duration', () => {
    const content = JSON.stringify(
      makeActionsTakenComponent({ ...options, deletedMessagesCount: 3 })
    );

    assert(content.includes('"label":"Actions Taken"'));
    assert(content.includes('Deleted 3 messages'));
    assert(content.includes('Muted user for 1 hour'));
  });
});

void describe('spam-detection/logs -> makeAffectedChannelsComponent', () => {
  void it('should show a single affected channel with a separator', () => {
    const components = makeAffectedChannelsComponent(options);
    const content = JSON.stringify(components);
    const expectedContent = `**Affected Channel:** ${channelLink('123')}`;

    assert.strictEqual(components.length, 2);
    assert(content.includes(`"content":${JSON.stringify(expectedContent)}`));
    assert(!content.includes('Affected Channels'));
  });

  void it('should list multiple affected channels in a collapsible', () => {
    const components = makeAffectedChannelsComponent(crossChannelOptions);
    const content = JSON.stringify(components);
    const expectedContent = ['123', '456', '789']
      .map((channelId) => channelLink(channelId))
      .join('\n');

    assert.strictEqual(components.length, 1);
    assert(content.includes('"label":"Affected Channels"'));
    assert(content.includes(`"content":${JSON.stringify(expectedContent)}`));
    assert(!content.includes('Affected Channel:'));
  });

  void it('should show a single affected channel for a message edit rule', () => {
    const components = makeAffectedChannelsComponent(messageEditOptions);
    const content = JSON.stringify(components);
    const expectedContent = `**Affected Channel:** ${channelLink('123')}`;

    assert.strictEqual(components.length, 2);
    assert(content.includes(`"content":${JSON.stringify(expectedContent)}`));
  });
});
