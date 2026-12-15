# Proposal

## Why

Levels 2 and 3 and dormancy all depend on knowing which days a member was active. This change records activity — one row per member per UTC day — so later items can evaluate monthly activity and dormancy thresholds. It is child item 2 of epic #157, building on the level foundation from #158.

## What Changes

- Add a new `ActivityDay` Prisma model (`activity_days` table) with a composite primary key `(userId, date)` where `date` is a `YYYY-MM-DD` UTC string, plus its migration.
- Add `src/features/onboarding/activity.ts` with pure, testable helpers: `utcDayOf(date)`, `activeDaysInMonth(days, year, month)`, and `meetsMonthlyActivity(days, now, minDays)`.
- Add `src/features/onboarding/activity-events.ts` with Discord event listeners (`MessageCreate`, `ThreadCreate`, `VoiceStateUpdate`) that call `recordActivity` when appropriate, gated on the onboarding flag and skipping bots and dormant members.
- Add `recordActivity(userId, date)` that upserts an `activity_days` row (idempotent) and updates `lastActivityAt` on the member's `member_progress` row.
- Register the new events in `src/common/events/index.ts`.
- Add `activity.test.ts` covering all pure helpers and edge cases.

## Capabilities

### New Capabilities

- `onboarding`: Activity tracking for the onboarding system — recording one activity day per member per UTC day from messages, threads/forum posts, and voice channel joins, plus pure helpers for monthly activity evaluation.

### Modified Capabilities

- None.

## Impact

- `prisma/schema.prisma` — new `ActivityDay` model
- `prisma/migrations/` — new migration for `activity_days` table
- `src/features/onboarding/activity.ts` — new pure helper module
- `src/features/onboarding/activity-events.ts` — new Discord event listeners
- `src/features/onboarding/activity.test.ts` — new unit tests
- `src/common/events/index.ts` — register new events
