import { Events } from 'discord.js';
import { createEvent } from '@/common/events/create-event.js';
import { prisma } from '@/db/prisma.js';
import { config } from '@/env.js';
import { Level } from './constants.js';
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

    const progress = await prisma.memberProgress.upsert({
      where: { userId: member.id },
      update: {},
      create: { userId: member.id, level: Level.NewJoiner },
    });
    await applyLevelRoles(member, progress.level as Level);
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
