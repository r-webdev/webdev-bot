import { DAY } from '@/constants/time.js';
import {
  Collection,
  ComponentType,
  ForumThreadChannel,
  Message,
  MessageReaction,
} from 'discord.js';
import { log } from '@/util/logger.js';
import {
  MAX_VOTABLE_POSTS,
  RESULTS_AFTER_DAYS,
  VOTE_EMOJIS,
} from './config.js';

export type Post = { id: string; messageCount: number; likes: number };

export type VoteResult = { postId: string; rank: number; votes: number };

const DIGEST_TITLE = '## Showcase Digest';
const RESULTS_TITLE = '## Showcase Digest Results';

const CHANNEL_MENTION_REGEX = /<#(\d+)>/g;

export const filterByReaction = (
  reaction: MessageReaction,
  reactEmoji: string
): boolean => {
  return reaction.emoji.identifier === reactEmoji;
};

// Excludes bot authors and the starter message (which shares the thread id).
export const countHumanMessages = async (
  post: ForumThreadChannel
): Promise<number> => {
  const messages = await post.messages.fetch();
  return messages.filter(
    (message) => !message.author.bot && message.id !== post.id
  ).size;
};

export const convertPosts = async (
  posts: Collection<string, ForumThreadChannel>,
  reactEmoji: string
): Promise<Post[]> => {
  const settled = await Promise.allSettled(
    posts.map(async (post): Promise<Post> => {
      const firstMessage = await post.fetchStarterMessage();
      if (!firstMessage) {
        throw new ShowcaseDigestValidationError(
          'Something went wrong, please try again later.',
          'Failed to get starter message under showcase-digest'
        );
      }
      const likes =
        firstMessage.reactions.cache.find((reaction) => {
          return filterByReaction(reaction, reactEmoji);
        })?.count ?? 0;
      return {
        id: post.id,
        messageCount: await countHumanMessages(post),
        likes,
      };
    })
  );

  return settled.flatMap((result) => {
    if (result.status === 'rejected') {
      if (result.reason instanceof ShowcaseDigestValidationError) {
        log('error', result.reason.message, {
          feature: 'showcase-digest',
          error: result.reason,
        });
      } else {
        log('error', 'Unexpected error in scheduled showcase digest', {
          feature: 'showcase-digest',
          error: result.reason,
        });
      }
      return [];
    }
    return [result.value];
  });
};

export const filterPostsByCreationTime = (
  posts: Collection<string, ForumThreadChannel>,
  lookbackN: number
): Collection<string, ForumThreadChannel> => {
  const now = new Date().getTime();
  return posts.filter((post) => {
    const creationTime = post.createdAt?.getTime();
    if (!creationTime) {
      log('error', 'Creation time is missing from post on showcase-digest', {
        feature: 'showcase-digest',
      });
      return false;
    }
    return creationTime > now - DAY * lookbackN;
  });
};

const startOfUtcDay = (timestamp: number): number => {
  const date = new Date(timestamp);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
};

// Compares whole UTC days (00:00 to 00:00) instead of exact elapsed time, so a
// digest posted at 16:00 on Friday already counts as 3 days old on Monday,
// regardless of the minute the digest message was created.
export const isWithinResultsWindow = (
  digestCreatedTimestamp: number,
  now: number
): boolean => {
  const daysElapsed = Math.round(
    (startOfUtcDay(now) - startOfUtcDay(digestCreatedTimestamp)) / DAY
  );
  return (
    daysElapsed >= RESULTS_AFTER_DAYS && daysElapsed < RESULTS_AFTER_DAYS + 1
  );
};

const firstTextDisplayContent = (message: Message): string | undefined => {
  const container = message.components[0];
  if (!container || container.type !== ComponentType.Container) {
    return undefined;
  }
  const firstComponent = container.components[0];
  if (!firstComponent || firstComponent.type !== ComponentType.TextDisplay) {
    return undefined;
  }
  return firstComponent.content;
};

export const isResultsMessage = (message: Message): boolean => {
  return firstTextDisplayContent(message)?.startsWith(RESULTS_TITLE) === true;
};

export const isDigestMessage = (message: Message): boolean => {
  const content = firstTextDisplayContent(message);
  return (
    content?.startsWith(DIGEST_TITLE) === true &&
    !content.startsWith(RESULTS_TITLE)
  );
};

export const parseDigestPostIds = (message: Message): string[] => {
  const container = message.components[0];
  if (!container || container.type !== ComponentType.Container) {
    return [];
  }

  const postIds: string[] = [];
  for (const component of container.components) {
    if (component.type !== ComponentType.TextDisplay) {
      continue;
    }
    for (const match of component.content.matchAll(CHANNEL_MENTION_REGEX)) {
      postIds.push(match[1]);
    }
  }
  return postIds;
};

export const tallyDigestVotes = (
  postIds: string[],
  reactions: Collection<string, MessageReaction>
): VoteResult[] => {
  return postIds.slice(0, MAX_VOTABLE_POSTS).map((postId, index) => {
    const emoji = VOTE_EMOJIS[index];
    const reaction = reactions.find((entry) => entry.emoji.name === emoji);
    // The bot seeds every voting emoji, so its own reaction is not a vote.
    const botVote = reaction?.me ? 1 : 0;
    const votes = Math.max((reaction?.count ?? 0) - botVote, 0);
    return { postId, rank: index + 1, votes };
  });
};

export const rankVoteResults = (results: VoteResult[]): VoteResult[] => {
  return [...results].sort((resultA, resultB) => {
    if (resultB.votes !== resultA.votes) {
      return resultB.votes - resultA.votes;
    }
    return resultA.rank - resultB.rank;
  });
};

export class ShowcaseDigestValidationError extends Error {
  externalMessage: string;
  constructor(internalMessage: string, externalMessage: string) {
    super(internalMessage);
    this.externalMessage = externalMessage;
    this.name = 'ShowcaseDigestValidationError';
  }
  public getExternalMessage(): string {
    return this.externalMessage;
  }
}
