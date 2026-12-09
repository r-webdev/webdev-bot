# Moderation — Item 1 Implementation Spec: Sanction Subsystem Foundation

- **Issue:** TBD (epic TBD, child item 1)
- **Epic spec:** `docs/spec/moderation/moderation.md`
- **Implementation branch:** `feat/<issue>/moderation-sanctions`, cut from `main`
- **PR:** title `feat(#<issue>): sanction subsystem — store, DB sync, release scheduler`, body `Closes #<issue>`
- **Status:** draft — depends on epic open questions 1, 2 and 6

## 1. Goal

Build the shared foundation for bans and timeouts:

- a `moderation_sanctions` table;
- an in-memory store that holds runtime state;
- write-behind sync to the database via Prisma;
- a scheduler that lifts temporary bans when they end;
- startup reconciliation;
- a listener for unbans done outside the bot.

The service also applies bans, unbans and timeouts through Discord, so that items 3 and 4 only call it. No command is added in this item, and nothing changes for members.

## 2. Acceptance criteria

- [ ] `SanctionService.ban` with a duration bans the user, stores the sanction in memory, persists it, and unbans the user when `releaseAt` is reached.
- [ ] A ban longer than about 24.8 days (the `setTimeout` limit) is still lifted on time, because the timer is clamped and re-armed.
- [ ] After a restart, active sanctions are loaded from the DB. Bans whose `releaseAt` passed while the bot was offline are lifted during startup.
- [ ] If a DB write fails, the action still takes effect. The record is retried until it is persisted.
- [ ] Unbanning a user in the Discord UI sets `releasedAt` on their active ban, so the scheduler does not try to unban them again.
- [ ] If the scheduled unban finds the user already unbanned (Discord error 10026, Unknown Ban), the sanction counts as released.
- [ ] A new ban or timeout for a user who already has an active sanction of that type supersedes it, so there is only one active sanction per user and type.
- [ ] `SanctionService.timeout` rejects durations over 28 days. The timeout row is released at `releaseAt` without a Discord call.
- [ ] Unit tests cover the store, the timer delay calculation, and the reconciliation that selects which sanctions are due.

## 3. Locked decisions

1. **Memory holds runtime state.** Every read goes to the in-memory store. Writes update memory and re-arm the scheduler first, then persist with `upsert`. If persisting fails, the record is added to an `unsynced` set, which a retry interval flushes every minute.
2. **IDs are created in memory** with `crypto.randomUUID()`, so a sanction has a stable ID before the DB knows about it.
3. **Discord first, then record.** If the Discord call (ban or timeout) throws, nothing is stored and the error goes to the caller (AGENTS.md error handling).
4. **Memory holds only active sanctions**, plus released ones that are not yet synced. Released and synced rows live only in the DB.
5. **A single timer** is armed for the earliest `releaseAt`, with the delay clamped to `2 ** 31 - 1` ms. When it fires: release everything due, then re-arm. With one guild there are few active sanctions, so a linear scan is enough and no heap is needed.
6. **Timeouts are lifted by Discord.** At `releaseAt`, the timeout row is only marked released.
7. **The service makes no permission checks.** Hierarchy and role checks belong to the commands (items 3 and 4). The service trusts its callers.
8. **Release failures other than 10026** are logged, and the sanction stays active. The scheduler tries it again after `RELEASE_RETRY_DELAY` (5 minutes).
9. **Migration via `pnpm migrate:dev`.** No hand-written SQL.

## 4. Data model

```prisma
enum SanctionType {
  BAN
  TIMEOUT
}

// Bans and timeouts applied by the bot. Rows are kept after release for
// history; releasedAt marks the end. releaseAt is null for permanent bans.
model ModerationSanction {
  id          String       @id
  userId      String
  type        SanctionType
  reason      String
  moderatorId String
  incidentAt  DateTime
  releaseAt   DateTime?
  releasedAt  DateTime?

  @@index([releasedAt, releaseAt])
  @@index([userId, type])
  @@map("moderation_sanctions")
}
```

| Column        | Type             | Why                                                                                        |
| ------------- | ---------------- | ------------------------------------------------------------------------------------------ |
| `id`          | String, PK       | UUID created in memory (decision 2).                                                       |
| `userId`      | String           | The sanctioned user's snowflake.                                                           |
| `type`        | `SanctionType`   | `BAN` or `TIMEOUT`.                                                                        |
| `reason`      | String           | Shown in logs and in the Discord audit log reason.                                         |
| `moderatorId` | String           | The member who acted, or the bot's own user ID for automated actions.                      |
| `incidentAt`  | DateTime         | When the action was taken.                                                                 |
| `releaseAt`   | DateTime?        | When the sanction ends. Null means a permanent ban.                                        |
| `releasedAt`  | DateTime?        | When it actually ended: expired, unbanned manually, or superseded. Null means still active. |

Startup query: `where: { releasedAt: null }`, served by the `[releasedAt, releaseAt]` index. After the schema change, run `pnpm prisma:generate`. `SanctionType` is imported from `@/generated/prisma/enums.js`, the same way as `OptionKey`.

## 5. Configuration

None. Release log entries go to the existing `config.channelIds.repelLogs` through `SERVER_CHANNELS.repelLogs` (project convention: reuse existing channel config). `GatewayIntentBits.GuildModeration` is already in `baseIntents`, so `GuildBanRemove` is delivered.

## 6. Files

```
prisma/schema.prisma                                       MODIFY  add SanctionType + ModerationSanction
prisma/migrations/<ts>_add_moderation_sanctions/           NEW     generated by pnpm migrate:dev
src/features/moderation/sanctions/constants.ts             NEW     timer and duration limits
src/features/moderation/sanctions/types.ts                 NEW     Sanction type
src/features/moderation/sanctions/sanction-store.ts        NEW     in-memory store (pure, no I/O)
src/features/moderation/sanctions/sanction-store.test.ts   NEW
src/features/moderation/sanctions/schedule.ts              NEW     pure timer helpers
src/features/moderation/sanctions/schedule.test.ts         NEW
src/features/moderation/sanctions/sanction-repository.ts   NEW     Prisma reads and writes
src/features/moderation/sanctions/sanction-service.ts      NEW     public API, Discord calls, scheduler, sync
src/features/moderation/sanctions/events.ts                NEW     GuildBanRemove listener
src/common/events/index.ts                                 MODIFY  register the GuildBanRemove event
src/features/ready/index.ts                                MODIFY  await SanctionService.initialize(guild)
```

## 7. Module specs

### 7.1 `constants.ts`

```ts
export const MAX_TIMER_DELAY = 2 ** 31 - 1;
export const MAX_TIMEOUT_DURATION = 28 * DAY;
export const SYNC_RETRY_INTERVAL = 1 * MINUTE;
export const RELEASE_RETRY_DELAY = 5 * MINUTE;
```

### 7.2 `types.ts`

```ts
export type Sanction = {
  id: string;
  userId: string;
  type: SanctionType;
  reason: string;
  moderatorId: string;
  incidentAt: Date;
  releaseAt: Date | null;
  releasedAt: Date | null;
};
```

This mirrors the Prisma row, so repository conversion is the identity function.

### 7.3 `sanction-store.ts`: pure in-memory state

A class instance exported as a singleton (`SanctionStore`, the same pattern as `TagsCache`). It has no Discord or Prisma imports, so it can be tested on its own.

| Method                         | Behaviour                                                                                                                                                         |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `load(sanctions)`              | Replaces the contents with the active sanctions read from the DB.                                                                                                 |
| `add(sanction)`                | Stores the sanction. If the user already has an active sanction of the same type, that one gets `releasedAt = sanction.incidentAt` and is returned, so the caller persists it. |
| `getActive(userId, type)`      | The active sanction, or `undefined`.                                                                                                                              |
| `release(id, releasedAt)`      | Sets `releasedAt` and returns the updated sanction. Throws if the ID is unknown or already released.                                                              |
| `listDue(now)`                 | Active sanctions with `releaseAt !== null && releaseAt <= now`.                                                                                                   |
| `nextReleaseAt()`              | The earliest non-null `releaseAt` among active sanctions, or `null`.                                                                                              |
| `markUnsynced(id)` / `markSynced(id)` / `listUnsynced()` | Tracks failed writes. `markSynced` drops released sanctions from memory (decision 4).                                                     |
| `markReleasing(id)` / `clearReleasing(id)` / `isReleasing(id)` | Stops a timer release and a manual unban from processing the same sanction at once.                                               |

### 7.4 `schedule.ts`: pure timer helpers

```ts
export const computeTimerDelay = (nextReleaseAt: Date | null, now: number): number | null
```

- Returns `null` when `nextReleaseAt` is `null`, which means no timer is needed.
- Otherwise returns `Math.min(Math.max(0, nextReleaseAt.getTime() - now), MAX_TIMER_DELAY)`.

### 7.5 `sanction-repository.ts`

- `loadActive(): Promise<Sanction[]>` runs `findMany({ where: { releasedAt: null } })`.
- `save(sanction): Promise<void>` runs `upsert` by `id`, writing every column. It is idempotent, so retries are safe.

### 7.6 `sanction-service.ts`: public API

```ts
export const SanctionService = {
  initialize(guild: Guild): Promise<void>;
  ban(input: {
    guild: Guild;
    userId: string;
    reason: string;
    moderatorId: string;
    duration?: number;            // ms; omitted = permanent
    deleteMessageSeconds?: number; // 0..604800, passed to Discord
  }): Promise<Sanction>;
  timeout(input: {
    member: GuildMember;
    reason: string;
    moderatorId: string;
    duration: number;             // ms, 1..MAX_TIMEOUT_DURATION
  }): Promise<Sanction>;
  unban(input: {
    guild: Guild;
    userId: string;
    reason: string;
    moderatorId: string;
  }): Promise<void>;
  handleExternalUnban(userId: string): Promise<void>;
  getActive(userId: string, type: SanctionType): Sanction | undefined;
};
```

**Write path** (`ban`, `timeout`):

1. Validate the duration. `timeout` throws above `MAX_TIMEOUT_DURATION`.
2. Call Discord: `guild.bans.create(userId, { reason, deleteMessageSeconds })` or `member.timeout(duration, reason)`. If it throws, rethrow; nothing is stored.
3. Build the `Sanction` and call `SanctionStore.add`.
4. Re-arm the scheduler.
5. Persist the new sanction and any superseded one, without awaiting the result in the caller's path. If persisting fails, call `markUnsynced`.
6. Return the sanction.

**`unban`:**

1. Call `guild.bans.remove(userId, reason)`. Error 10026 is ignored.
2. If the user has an active ban, release it in the store, persist, and re-arm.
3. A permanent ban made outside the bot has no row, so in that case only the Discord call runs.

**Scheduler** (module-level state, not exported):

- `rearm()` clears the current timer and calls `computeTimerDelay(SanctionStore.nextReleaseAt(), Date.now())`. If that returns a delay, it runs `setTimeout(processDue, delay)`.
- `processDue()` releases each due sanction that is not already releasing:
  - **Ban:** `guild.bans.remove(userId, 'Temporary ban expired')`. Error 10026 counts as success. On any other error, log it and leave the sanction active; `releaseAt` stays unchanged, and the next run is pushed to at least `RELEASE_RETRY_DELAY`.
  - **Timeout:** no Discord call.
  - **On success:** release the sanction in the store, persist it, and post a simple entry to `repelLogs`: "Temporary ban for `<user mention>` expired and was lifted." (discord.js `userMention`).
  - Finally, call `rearm()`.

**`initialize(guild)`:**

1. `SanctionStore.load(await repository.loadActive())`.
2. `await processDue()` to lift bans that expired while the bot was offline.
3. `rearm()`.
4. `setInterval(flushUnsynced, SYNC_RETRY_INTERVAL)`.

If the DB load throws, the error propagates to the `ready` handler. The handler logs it, and the subsystem stays uninitialized; the bot keeps running.

**`handleExternalUnban(userId)`:** if an active ban exists that is not currently releasing, release it with `releasedAt = now`, persist, and re-arm.

### 7.7 `events.ts`

```ts
export const guildBanRemoveEvent = createEvent(
  { name: Events.GuildBanRemove },
  async (ban) => SanctionService.handleExternalUnban(ban.user.id)
);
```

An unban made by the bot also fires this event. By then the store has already released the sanction, so the call does nothing.

### 7.8 `ready/index.ts`

Add `await SanctionService.initialize(guild)` after `resolveChannels(guild)`, wrapped in try/catch with a `moderation` logger, matching the other initializers.

## 8. Tests

- `sanction-store.test.ts`:
  - `add` supersedes the active sanction of the same type and leaves the other type alone;
  - `listDue` covers the boundary (`releaseAt === now` is due) and permanent bans, which are never due;
  - `nextReleaseAt` picks the earliest date;
  - `release` throws on an unknown or already released ID;
  - `markSynced` drops released sanctions;
  - the `releasing` guard works.
- `schedule.test.ts`: `computeTimerDelay` returns `null` with no sanctions, `0` for a past date, the exact delay for a near date, and `MAX_TIMER_DELAY` for a 30-day ban.
- The service and repository have no unit tests: they wrap Discord and Prisma calls, and the logic worth testing lives in the pure modules. They are covered by manual verification (section 9).

## 9. Verification

1. `pnpm migrate:dev`, `pnpm prisma:generate`, `pnpm typecheck`, `pnpm lint`, `pnpm fmt:check`, `pnpm test`.
2. In a test guild, from a temporary debug script or REPL, call `SanctionService.ban` with a 1-minute duration. The user is banned, a row appears with `releasedAt` null, and about a minute later the user is unbanned, `releasedAt` is set, and a log entry is posted.
3. Ban for 2 minutes, stop the bot, wait 3 minutes, start it. The user is unbanned during startup.
4. Ban for 1 hour, then unban in the Discord UI. The row's `releasedAt` is set.
5. Make `SanctionRepository.save` throw (temporary local change), then ban. The ban still applies and the error is logged. Revert the change; within a minute the row is persisted.

## 10. Out of scope

Commands (item 3), purge (item 2), the repel migration (item 4), message logging (item 5), recording bans made outside the bot (epic open question 7), case numbers and `modlogs`, and moving spam detection's timeouts onto the service.

## 11. Risks

- **Superseding races:** two bans for the same user at almost the same time. Discord sees two ban calls, which is harmless. The store keeps the later one active and marks the earlier one superseded, so both rows end up consistent.
- **Unsynced data lost on crash:** if the process dies before a failed write is retried, the sanction is lost from the DB. The Discord ban still stands, but it would not be lifted automatically. This is accepted as the trade-off of write-behind sync. The retry interval keeps the window small.
- **Clock skew or long sleeps:** the timer re-checks `listDue(Date.now())` when it fires, so a late wake-up still releases the right sanctions.
- **Bot role hierarchy:** the bot cannot ban or unban above its own role. Callers check this first (item 3); the service surfaces the Discord error.
