import {
  AttachmentBuilder,
  type Channel,
  channelLink,
  CollapsibleBuilder,
  CollapsibleItemBuilder,
  Colors,
  ContainerBuilder,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  type Message,
  MessageFlags,
  SectionBuilder,
  SeparatorBuilder,
  SeparatorSpacingSize,
  TextDisplayBuilder,
  ThumbnailSize,
} from 'discord.js';
import { timeToString } from '@/constants/time.js';
import { buildSpamBanButtons } from '@/features/ban-buttons/spam-ban-buttons.js';
import type { Rule } from './rules-config.js';
import { isImage } from '@/util/messages.js';
import { clampText } from '@/util/text.js';

export type LogFunctionOptions<T = Rule> = {
  messages: Message[];
  attachments: AttachmentBuilder[];
  reason: string;
  deletedMessagesCount: number;
  muteDuration?: number;
  logChannel?: Channel;
  rule: T;
};

const MAX_COLLAPSED_MESSAGES = 5;
const NO_TEXT_CONTENT = '[No Text Content]';

export type LogFunction<T = Rule> = (
  options: LogFunctionOptions<T>
) => Promise<void>;

export const makeLogMessageTitleAndContent = (
  title: string,
  content: string
) => {
  return `**${title}** ${content}`;
};

export const getAuthor = (messages: Message[]) => {
  return messages[0].author;
};
export const getChannels = (messages: Message[]) => {
  const affectedChannels = new Set(
    messages.map((message) => message.channelId)
  );
  return Array.from(affectedChannels).map((id) => channelLink(id));
};

export const makeHeaderComponent = <T extends Rule>(
  options: LogFunctionOptions<T>
) => {
  const author = getAuthor(options.messages);
  const content = [
    makeLogMessageTitleAndContent('Rule Broken:', `${options.reason}`),
    makeLogMessageTitleAndContent('User:', `<@${author.id}>`),
  ];
  switch (options.rule.type) {
    case 'crossChannel': {
      content.push(
        `Posted in **${options.rule.channelCount}** channels within **${timeToString(options.rule.timeframe)} **\n`
      );
      break;
    }
    case 'frequencyBased': {
      content.push(
        `Sent **${options.rule.frequency}** messages within **${timeToString(options.rule.timeframe)}**\n`
      );
      break;
    }
  }

  return new SectionBuilder()
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(content.join('\n'))
    )
    .setThumbnailAccessory((thumbnail) =>
      thumbnail.setURL(author.displayAvatarURL()).setSize(ThumbnailSize.Small)
    )
    .toJSON();
};

export const makeFlaggedMessagesComponents = async <T extends Rule>(
  options: LogFunctionOptions<T>
) => {
  const [first, ...rest] = options.messages;
  const images = options.attachments.filter((attachment) =>
    isImage(attachment.name)
  );
  const components: (
    | TextDisplayBuilder
    | MediaGalleryBuilder
    | CollapsibleBuilder
    | SeparatorBuilder
  )[] = [];

  if (options.rule.type === 'crossChannel' || rest.length === 0) {
    components.push(
      new TextDisplayBuilder().setContent(
        makeLogMessageTitleAndContent(
          'Flagged Message:',
          `\n${clampText(first.content, 1000) || NO_TEXT_CONTENT}`
        )
      )
    );
  } else {
    const hiddenMessagesCount =
      options.messages.length - MAX_COLLAPSED_MESSAGES;
    const previews = options.messages
      .slice(0, MAX_COLLAPSED_MESSAGES)
      .map((message) => clampText(message.content, 200) || NO_TEXT_CONTENT);
    if (hiddenMessagesCount > 0) {
      previews.push(`...and ${hiddenMessagesCount} more`);
    }

    components.push(
      new CollapsibleBuilder().addItems(
        new CollapsibleItemBuilder({
          label: 'Flagged Messages',
          description: `${options.messages.length} messages`,
          components: previews
            .flatMap((preview, i) => {
              const text = new TextDisplayBuilder().setContent(preview);

              return i === 0
                ? [text]
                : [new SeparatorBuilder().setDivider(true), text];
            })
            .map((component) => component.toJSON()),
        })
      )
    );
  }

  if (first.attachments.size > 0) {
    components.push(
      new TextDisplayBuilder().setContent(
        makeLogMessageTitleAndContent(
          'Attachments:',
          first.attachments.map((attachment) => attachment.name).join(', ')
        )
      )
    );
  }

  if (images.length > 0) {
    components.push(
      new MediaGalleryBuilder().addItems(
        images.map((image) =>
          new MediaGalleryItemBuilder()
            .setURL(`attachment://${image.name}`)
            .setSpoiler(image.spoiler)
        )
      )
    );
  }

  if (rest.length === 0) {
    components.push(
      new SeparatorBuilder()
        .setDivider(true)
        .setSpacing(SeparatorSpacingSize.Small)
    );
  }

  return {
    flaggedMessagesComponents: components.map((component) =>
      component.toJSON()
    ),
    files: images,
  };
};

export const makeActionsTakenComponent = <T extends Rule>(
  options: LogFunctionOptions<T>
) => {
  const content: string[] = [];
  if (options.deletedMessagesCount > 0) {
    content.push(
      `- Deleted ${options.deletedMessagesCount} message${options.deletedMessagesCount > 1 ? 's' : ''}\n`
    );
  }
  if (options.muteDuration) {
    content.push(`- Muted user for ${timeToString(options.muteDuration)}\n`);
  }

  if (content.length === 0) {
    return new TextDisplayBuilder()
      .setContent('No actions were taken.')
      .toJSON();
  }
  return new CollapsibleBuilder()
    .addItems((collapsibleItem) =>
      collapsibleItem
        .setLabel('Actions Taken')
        .addTextDisplayComponents((textDisplay) =>
          textDisplay.setContent(content.join('\n'))
        )
    )
    .toJSON();
};

export const makeAffectedChannelsComponent = <T extends Rule>(
  options: LogFunctionOptions<T>
) => {
  const channels = getChannels(options.messages);
  if (channels.length > 1) {
    return [
      new CollapsibleBuilder()
        .addItems((collapsibleItem) =>
          collapsibleItem
            .setLabel('Affected Channels')
            .addTextDisplayComponents((textDisplay) =>
              textDisplay.setContent(channels.join('\n'))
            )
        )
        .toJSON(),
    ];
  }

  return [
    new TextDisplayBuilder().setContent(
      makeLogMessageTitleAndContent(
        'Affected Channel:',
        channelLink(options.messages[0].channelId)
      )
    ),
    new SeparatorBuilder()
      .setSpacing(SeparatorSpacingSize.Small)
      .setDivider(true),
  ].map((component) => component.toJSON());
};

export const defaultLogFunction: LogFunction = async (options) => {
  const author = options.messages[0].author;

  if (!options.logChannel?.isSendable()) {
    return;
  }

  const header = makeHeaderComponent(options);

  const { files, flaggedMessagesComponents } =
    await makeFlaggedMessagesComponents(options);

  const actionsTaken = makeActionsTakenComponent(options);

  const affectedChannels = makeAffectedChannelsComponent(options);

  const separator = new SeparatorBuilder()
    .setDivider(true)
    .setSpacing(SeparatorSpacingSize.Small)
    .toJSON();

  const container = new ContainerBuilder({
    accent_color: Colors.DarkRed,
    components: [
      header,
      separator,
      ...flaggedMessagesComponents,
      ...affectedChannels,
      actionsTaken,
    ],
  });

  const banButtons = buildSpamBanButtons(author.id);

  await options.logChannel.send({
    flags: MessageFlags.IsComponentsV2,
    allowedMentions: { parse: [] },
    components: [container, banButtons],
    files,
  });
};
