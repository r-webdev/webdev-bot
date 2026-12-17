import { SERVER_CHANNELS } from '@/constants/channels.js';
import { config } from '@/env.js';
import { getCommandUser } from '@/util/member.js';
import { isStaff } from '@/util/permissions.js';
import {
  HONORABLE_MENTION_EMOJI,
  LOOKBACK_N,
  MAX_VOTABLE_POSTS,
  REACT_EMOJI,
  TOP_MEDAL_EMOJIS,
  VOTE_EMOJIS,
} from './config.js';
import {
  ButtonInteraction,
  ChatInputCommandInteraction,
  Collection,
  MessageFlags,
  ContainerBuilder,
  TextDisplayBuilder,
  ForumThreadChannel,
  Guild,
  GuildMember,
  channelMention,
  roleMention,
} from 'discord.js';
import {
  convertPosts,
  filterPostsByCreationTime,
  isDigestMessage,
  isResultsMessage,
  isWithinResultsWindow,
  parseDigestPostIds,
  rankVoteResults,
  tallyDigestVotes,
  type Post,
  type VoteResult,
  ShowcaseDigestValidationError,
} from './util.js';
import { createLogger } from '@/util/logger.js';
import { parseShowcaseMessage } from '@/features/showcase/util.js';

const logger = createLogger('showcase-digest');

const postProcessor = async (posts: Collection<string, ForumThreadChannel>) => {
  const postsUnordered: Post[] = await convertPosts(posts, REACT_EMOJI);
  const byLikesDescending = (postA: Post, postB: Post) => {
    return postB.likes - postA.likes;
  };
  return postsUnordered.sort(byLikesDescending);
};

function createContainer(posts: Post[]): ContainerBuilder {
  if (posts.length == 0) {
    throw new ShowcaseDigestValidationError(
      'Something went wrong. Please try again later.',
      'createContainer passed posts[] with length 0. Impossible scenario.'
    );
  }

  const container = new ContainerBuilder();
  container.addTextDisplayComponents(
    new TextDisplayBuilder().setContent(
      '## Showcase Digest\nThe top posts from the showcase over the last two weeks. Vote for your favourites by reacting with the matching number below.'
    )
  );

  const votablePosts = posts.slice(0, MAX_VOTABLE_POSTS);
  votablePosts.forEach((post, index) => {
    container.addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `${VOTE_EMOJIS[index]} ${channelMention(post.id)} (Comments: ${post.messageCount})`
      )
    );
  });

  container.addTextDisplayComponents(
    new TextDisplayBuilder().setContent(
      `-# ${roleMention(config.roleIds.digestRole)}`
    )
  );

  return container;
}

export const createShowcaseDigest = async (): Promise<void> => {
  const digestChannel = SERVER_CHANNELS.showcaseDigest;
  const forumChannel = SERVER_CHANNELS.showcase;
  const posts = filterPostsByCreationTime(
    forumChannel.threads.cache,
    LOOKBACK_N
  );

  if (posts.size === 0) {
    throw new ShowcaseDigestValidationError(
      'There was no posts to be displayed in Showcase Digest.',
      'There was no posts to display in this digest.'
    );
  }

  const postsOrdered: Post[] = await postProcessor(posts);
  const container = createContainer(postsOrdered);

  const message = await digestChannel.send({
    flags: MessageFlags.IsComponentsV2,
    components: [container],
    allowedMentions: { roles: [config.roleIds.digestRole] },
  });

  // Reactions are added sequentially to keep them in rank order on the message.
  const votableCount = Math.min(postsOrdered.length, MAX_VOTABLE_POSTS);
  for (let index = 0; index < votableCount; index += 1) {
    await message.react(VOTE_EMOJIS[index]);
  }
};

export const processShowcaseDigestResults = async (
  options: { force?: boolean } = {}
): Promise<void> => {
  const digestChannel = SERVER_CHANNELS.showcaseDigest;
  const recentMessages = await digestChannel.messages.fetch({ limit: 50 });
  const botId = digestChannel.client.user.id;

  const digestMessage = recentMessages.find(
    (message) => message.author.id === botId && isDigestMessage(message)
  );

  if (!digestMessage) {
    throw new ShowcaseDigestValidationError(
      'No showcase digest found to process for results.',
      'There is no recent showcase digest to process.'
    );
  }

  if (!options.force) {
    if (!isWithinResultsWindow(digestMessage.createdTimestamp, Date.now())) {
      logger.info(
        'Most recent showcase digest is not within the results window, skipping.'
      );
      return;
    }

    const alreadyAnnounced = recentMessages.some(
      (message) =>
        message.author.id === botId &&
        isResultsMessage(message) &&
        message.createdTimestamp > digestMessage.createdTimestamp
    );
    if (alreadyAnnounced) {
      logger.info('Showcase digest results have already been announced.');
      return;
    }
  }

  const postIds = parseDigestPostIds(digestMessage);
  if (postIds.length === 0) {
    throw new ShowcaseDigestValidationError(
      'Could not recover any posts from the showcase digest.',
      'Could not read any posts from the latest showcase digest.'
    );
  }

  const results = rankVoteResults(
    tallyDigestVotes(postIds, digestMessage.reactions.cache)
  );

  const container = new ContainerBuilder();
  container.addTextDisplayComponents(
    new TextDisplayBuilder().setContent(
      '## Showcase Digest Results\nVoting has closed. Here are the showcase posts ranked by the number of votes they received.'
    )
  );

  const formatResultLine = (result: VoteResult, prefix: string): string => {
    const voteLabel = result.votes === 1 ? 'vote' : 'votes';
    return `${prefix} ${channelMention(result.postId)} - ${result.votes} ${voteLabel}`;
  };

  const topCount = TOP_MEDAL_EMOJIS.length;
  const topResults = results.slice(0, topCount);
  const honorableMentions = results.slice(topCount);

  container.addTextDisplayComponents(
    new TextDisplayBuilder().setContent(
      `### Top ${topCount}\n${topResults
        .map((result, index) =>
          formatResultLine(result, TOP_MEDAL_EMOJIS[index])
        )
        .join('\n')}`
    )
  );

  if (honorableMentions.length > 0) {
    container.addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `### Honorable mentions\n${honorableMentions
          .map((result) => formatResultLine(result, HONORABLE_MENTION_EMOJI))
          .join('\n')}`
      )
    );
  }

  container.addTextDisplayComponents(
    new TextDisplayBuilder().setContent(
      `-# ${roleMention(config.roleIds.digestRole)}`
    )
  );

  const previousResultsMessage = recentMessages.find(
    (message) => message.author.id === botId && isResultsMessage(message)
  );
  const previousWinnerPostIds = previousResultsMessage
    ? parseDigestPostIds(previousResultsMessage).slice(0, topCount)
    : [];
  const winnerPostIds = topResults
    .filter((result) => result.votes > 0)
    .map((result) => result.postId);

  await digestChannel.send({
    flags: MessageFlags.IsComponentsV2,
    components: [container],
    allowedMentions: { roles: [config.roleIds.digestRole] },
  });

  try {
    await syncShowcaseWinnerRole(
      digestChannel.guild,
      previousWinnerPostIds,
      winnerPostIds
    );
  } catch (error) {
    logger.error('Failed to update the Showcase Winner role:', error);
  }
};

export const fetchPostAuthorIds = async (
  guild: Guild,
  postIds: string[]
): Promise<Set<string>> => {
  const authorIds = new Set<string>();
  for (const postId of postIds) {
    try {
      const post = await guild.channels.fetch(postId);
      if (!post?.isThread()) {
        continue;
      }
      const botId = guild.client.user.id;
      let authorId: string | null = post.ownerId;
      if (authorId === botId) {
        const starterMessage = await post.fetchStarterMessage();
        authorId = starterMessage
          ? parseShowcaseMessage(starterMessage.content).authorId
          : null;
      }
      if (authorId && authorId !== botId) {
        authorIds.add(authorId);
      }
    } catch (error) {
      logger.warn(`Could not fetch showcase post ${postId}:`, error);
    }
  }
  return authorIds;
};

const fetchMember = async (
  guild: Guild,
  userId: string
): Promise<GuildMember | undefined> => {
  try {
    return await guild.members.fetch(userId);
  } catch {
    logger.warn(
      `Could not fetch member ${userId} for the Showcase Winner role`
    );
    return undefined;
  }
};

export const syncShowcaseWinnerRole = async (
  guild: Guild,
  previousWinnerPostIds: string[],
  winnerPostIds: string[]
): Promise<void> => {
  const roleId = config.roleIds.showcaseWinner;

  const previousHolderIds = await fetchPostAuthorIds(
    guild,
    previousWinnerPostIds
  );
  const role = await guild.roles.fetch(roleId);

  role?.members.forEach((member) => previousHolderIds.add(member.id));

  await Promise.all(
    [...previousHolderIds].map(async (userId) => {
      const member = await fetchMember(guild, userId);
      if (member?.roles.cache.has(roleId)) {
        await member.roles.remove(roleId, 'Showcase digest voting concluded');
      }
    })
  );

  const winnerIds = await fetchPostAuthorIds(guild, winnerPostIds);
  for (const userId of winnerIds) {
    const member = await fetchMember(guild, userId);
    await member?.roles.add(roleId, 'Showcase digest winner');
  }

  logger.info(
    `Showcase Winner role removed from ${previousHolderIds.size} previous holder(s) and granted to ${winnerIds.size} winner(s).`
  );
};

export const digestHandler = async (
  interaction: ButtonInteraction | ChatInputCommandInteraction
) => {
  if (!interaction.inGuild() || !interaction.guild) {
    await interaction.reply({
      content: 'This command can only be run in the web development discord.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (!isStaff(getCommandUser(interaction))) {
    await interaction.reply({
      content: 'Only server staff can run the showcase digest.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  // Seeding reactions involves several sequential REST calls that exceed the
  // 3 second interaction window, so acknowledge before doing the work.
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  try {
    await createShowcaseDigest();
  } catch (error: unknown) {
    if (error instanceof ShowcaseDigestValidationError) {
      logger.error(error.message);
      await interaction.editReply({ content: error.getExternalMessage() });
    } else {
      logger.error('An unexpected error caught:', error);
      await interaction.editReply({
        content: 'Something went wrong, please try again.',
      });
    }
    return;
  }

  await interaction.editReply({
    content: 'Successfully created a showcase digest!',
  });
};

export const digestResultsHandler = async (
  interaction: ButtonInteraction | ChatInputCommandInteraction
) => {
  if (!interaction.inGuild() || !interaction.guild) {
    await interaction.reply({
      content: 'This command can only be run in the web development discord.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (!isStaff(getCommandUser(interaction))) {
    await interaction.reply({
      content: 'Only server staff can run the showcase digest results.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  try {
    await processShowcaseDigestResults({ force: true });
  } catch (error: unknown) {
    if (error instanceof ShowcaseDigestValidationError) {
      logger.error(error.message);
      await interaction.editReply({ content: error.getExternalMessage() });
    } else {
      logger.error('An unexpected error caught:', error);
      await interaction.editReply({
        content: 'Something went wrong, please try again.',
      });
    }
    return;
  }

  await interaction.editReply({
    content: 'Successfully announced the showcase digest results!',
  });
};
