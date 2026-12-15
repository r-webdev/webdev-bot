# Design

## Context

Item 1 (#158) shipped the `MemberProgress` model, level roles, exemption rules, and join/leave listeners behind the `ONBOARDING_ENABLED` flag. This change adds activity tracking on top: one row per member per UTC day, recorded from Discord events. See proposal.md for motivation.

## Goals / Non-Goals

**Goals:**

- Record one activity day per member per UTC day from messages, thread/forum posts, and voice joins.
- Provide pure, testable helpers for monthly activity evaluation (used by items 5 and 6 later).
- Keep all event handlers gated on the onboarding flag and exempt bots/dormant members.

**Non-Goals:**

- Granting levels from activity (item 5) or dormancy enforcement (item 6).
- Backfilling activity for existing members.
- Channel permission changes.

## Decisions

1. **Date stored as `YYYY-MM-DD` string, not DateTime.** In SQLite, a string day key makes composite primary keys, uniqueness, and month grouping (`substr(date, 1, 7)`) simple and index-friendly. Time-of-day is irrelevant — only whole UTC days matter.

2. **Composite primary key `(userId, date)` on `ActivityDay`.** This makes `recordActivity` a natural upsert — ten messages in one day produce one row with no application-level deduplication logic.

3. **Pure helpers take `now` as a parameter.** `meetsMonthlyActivity(days, now, minDays)` and `utcDayOf(date)` accept the current time explicitly, so tests need no Discord objects and no real clock.

4. **`lastActivityAt` updated on `MemberProgress` alongside the activity row.** Items 5/6 need a fast "last active" lookup; storing it on the progress row avoids a `MAX(date)` query per member.

5. **Voice activity only on join** (`oldState.channelId === null && newState.channelId !== null`). Leaving or moving inside voice adds nothing, per the business spec.

6. **Events gated on flag + exemption checks inline.** Each listener checks `config.onboarding.enabled` and skips bots (`isExemptFromLevels`) and dormant members (`memberProgress.dormant === true`) before recording.

### Alternatives considered

- **Separate `lastActivityAt` query instead of column on MemberProgress**: rejected — every dormancy check (item 6) would need a join or subquery.
- **DateTime column with date truncation**: rejected — SQLite date functions on DateTime strings are more fragile than plain `YYYY-MM-DD` string comparison and grouping.

## Risks / Trade-offs

- **High-frequency writes**: every message triggers an upsert. At single-guild scale this is fine for SQLite, and the upsert is idempotent so retries are safe.
- **VoiceStateUpdate fires often**: the handler is a no-op for moves/leaves, so the cost is one boolean check per event.
- **Dormant check requires a DB read per event**: reading `memberProgress.dormant` on each message adds a PK lookup; acceptable at this scale.

## Migration Plan

1. Add `ActivityDay` model to `prisma/schema.prisma`.
2. Run `pnpm migrate:dev` to generate the migration, then `pnpm prisma:generate`.
3. Deploy — the feature is inert until `ONBOARDING_ENABLED=true`.

## Open Questions

None.
