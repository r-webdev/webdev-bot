import { Events } from 'discord.js';
import { createEvent } from '@/common/events/create-event.js';
import { prisma } from '@/db/prisma.js';
import { config } from '@/env.js';
import { isLevel, Level } from './constants.js';
import { isExemptFromLevels } from './exemptions.js';
import { applyLevelRoles } from './roles.js';

export const guildMemberAddEvent = createEvent(
  {
    name: Events.GuildMemberAdd,
  },
  async (member) => {
    if (!config.onboarding.enabled) {
      return;
    }
    if (isExemptFromLevels(member.user)) {
      return;
    }

    // Roles are applied before the row is persisted: if applying roles
    // fails, no divergent progress row is written and the next join retries.
    const existing = await prisma.memberProgress.findUnique({
      where: { userId: member.id },
    });
    const target =
      existing && isLevel(existing.level) ? existing.level : Level.NewJoiner;
    await applyLevelRoles(member, target);
    await prisma.memberProgress.upsert({
      where: { userId: member.id },
      update: { leftAt: null },
      create: { userId: member.id, level: Level.NewJoiner },
    });
  }
);

export const guildMemberRemoveEvent = createEvent(
  {
    name: Events.GuildMemberRemove,
  },
  async (member) => {
    if (!config.onboarding.enabled) {
      return;
    }
    if (isExemptFromLevels(member.user)) {
      return;
    }

    await prisma.memberProgress.updateMany({
      where: { userId: member.id },
      data: { leftAt: new Date() },
    });
  }
);
