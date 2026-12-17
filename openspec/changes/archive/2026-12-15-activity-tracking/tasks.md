# Tasks

## 1. Data model

- [x] 1.1 Add `ActivityDay` model to `prisma/schema.prisma` with `userId`, `date` (String, `YYYY-MM-DD`), composite PK `(userId, date)`, mapped to `activity_days`; verify with `pnpm prisma:generate` succeeding
- [x] 1.2 Run `pnpm migrate:dev` to generate the migration for the `activity_days` table; verify the migration SQL creates the table with the composite primary key

## 2. Pure activity helpers

- [x] 2.1 Create `src/features/onboarding/activity.ts` with `utcDayOf(date: Date): string` returning `YYYY-MM-DD` in UTC; verify with unit tests covering midnight UTC and month boundaries
- [x] 2.2 Add `activeDaysInMonth(days: string[], year: number, month: number): number` to `activity.ts`; verify with unit tests
- [x] 2.3 Add `meetsMonthlyActivity(days: string[], now: Date, minDays: number): boolean` to `activity.ts` — true only when each of the 3 calendar months before the current month of `now` has at least `minDays` active days; verify with unit tests covering: 36 days packed into 2 months rejected, 12 days in each of 3 months accepted, current month never counted, year boundary (January looks at Oct–Dec)
- [x] 2.4 Create `src/features/onboarding/activity.test.ts` with `node:test` covering all helpers and edge cases; verify with `pnpm test`

## 3. Activity recording and event listeners

- [x] 3.1 Add `recordActivity(userId: string, date: Date)` to `activity.ts` — upserts the `activity_days` row for `(userId, utcDayOf(date))` and updates `lastActivityAt` on `member_progress`; verify the function is idempotent (calling twice for the same day produces one row)
- [x] 3.2 Create `src/features/onboarding/activity-events.ts` with `MessageCreate` listener that records activity for non-bot, non-dormant members; verify it returns early when `config.onboarding.enabled` is false
- [x] 3.3 Add `ThreadCreate` listener to `activity-events.ts` that records activity for non-bot, non-dormant members; verify same gating
- [x] 3.4 Add `VoiceStateUpdate` listener to `activity-events.ts` that records activity only when joining a channel (`oldState.channelId === null && newState.channelId !== null`); verify leaving/moving adds nothing
- [x] 3.5 Register all three events in `src/common/events/index.ts`; verify with `pnpm typecheck`

## 4. Verification

- [x] 4.1 Run `pnpm test` and verify all activity tests pass alongside existing tests
- [x] 4.2 Run `pnpm typecheck`, `pnpm lint`, `pnpm fmt:check`, and `pnpm build`; verify all pass
