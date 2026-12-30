import * as cron from 'node-cron';
import { SERVER_CHANNELS } from '@/constants/channels.js';
import { prisma } from '@/db/prisma.js';
import { createLogger } from '@/util/logger.js';
import {
  EVENT_TIME_ZONE,
  type AdventPostStep,
  getAdventPostAction,
  getAdventPostSteps,
  getPostContent,
  getThreadTitle,
} from './advent-calendar.js';

const logger = createLogger('advent-of-code');

const createPost = async (step: AdventPostStep): Promise<void> => {
  const title = getThreadTitle(step.year, step.day);
  const thread = await SERVER_CHANNELS.adventOfCode.threads.create({
    name: title,
    message: { content: getPostContent(step) },
  });

  await prisma.adventOfCode.create({
    data: { year: step.year, day: step.day, threadId: thread.id },
  });

  logger.info(`✅ Created Advent of Code post: ${title}`);
};

const revealPost = async (
  threadId: string,
  step: AdventPostStep
): Promise<void> => {
  const thread = await SERVER_CHANNELS.adventOfCode.threads.fetch(threadId);

  if (!thread) {
    throw new Error(`Advent of Code thread ${threadId} was not found`);
  }

  if (thread.archived) {
    await thread.setArchived(false);
  }

  const starterMessage = await thread.fetchStarterMessage();

  if (!starterMessage) {
    throw new Error(`Advent of Code thread ${threadId} has no starter message`);
  }

  const content = getPostContent(step);

  if (starterMessage.content === content) {
    return;
  }

  await starterMessage.edit({ content });
  logger.info(`✅ Revealed Advent of Code day ${step.day} for ${step.year}`);
};

const processAdventPostStep = async (step: AdventPostStep): Promise<void> => {
  const existingPost = await prisma.adventOfCode.findUnique({
    where: { year_day: { year: step.year, day: step.day } },
  });

  const action = getAdventPostAction(step, existingPost !== null);

  if (action === 'create') {
    await createPost(step);
  }

  if (action === 'reveal' && existingPost) {
    await revealPost(existingPost.threadId, step);
  }
};

const runAdventPostCheck = async (): Promise<void> => {
  const steps = getAdventPostSteps(Temporal.Now.plainDateISO(EVENT_TIME_ZONE));

  for (const step of steps) {
    await processAdventPostStep(step).catch((error) => {
      logger.error(
        `❌ Failed to process Advent of Code day ${step.day} for ${step.year}`,
        { error }
      );
    });
  }
};

const runScheduledAdventPostCheck = (): void => {
  runAdventPostCheck().catch((error) => {
    logger.error('❌ Failed to check Advent of Code posts', {
      error,
    });
  });
};

/**
 * Posts each day's countdown before it opens, edits every post into its puzzle
 * link when the day opens, and re-checks daily at midnight EST.
 */
export function initializeAdventScheduler(): void {
  logger.info('🎄 Initializing Advent of Code scheduler...');

  runScheduledAdventPostCheck();

  cron.schedule('0 0 * * *', runScheduledAdventPostCheck, {
    timezone: EVENT_TIME_ZONE,
  });

  logger.info(
    '✅ Advent of Code scheduler initialized (runs daily at midnight EST)'
  );
}
