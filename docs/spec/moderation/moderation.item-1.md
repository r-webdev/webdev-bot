# Moderation — Item 1 Implementation Spec: Moderation Service Foundation

- **Issue:** TBD (epic TBD, child item 1)
- **Epic spec:** `docs/spec/moderation/moderation.md`
- **Implementation branch:** `feat/<issue>/moderation-service`, cut from `main`
- **PR:** title `feat(#<issue>): moderation service — tables, dispatch, expiry sweep`, body `Closes #<issue>`
- **Status:** draft

## 1. Goal

Build the shared foundation for every moderation action:

- the `ModerationAction` enum, the `Moderation` table (active temporary actions) and the `ModerationHistory` table (append-only log);
- `ModerationService.apply(action, request)`: the single entry point, where a `switch` dispatches to one handler per action;
- handlers for all nine actions, including their Discord calls, with `Mute` and `Repel` adding the mute role and `Purge` running the deletion the caller passes in;
- an expiry sweep, every `EXPIRY_SWEEP_INTERVAL`, that revokes temporary actions and writes a history row for each revoke;
- write-behind persistence with retry;
- `GuildBanAdd` and `GuildBanRemove` listeners that record bans and unbans made outside the bot, with the moderator and reason read from the audit log;
- a history query filtered by moderator, target, case number and date range, with a case number on every history row.

No command is added and no member-visible behaviour changes. Items 3 and 4 only call the service.

## 2. Acceptance criteria

- [ ] `apply('Ban', { endsAt })` bans the user, inserts a `Moderation` row, and writes a `Ban` history row with `moderationId` set to that row's ID.
- [ ] On the first sweep at or after `endsAt`, the Unban handler runs, the `Moderation` row is deleted, and an `Unban` history row is written with ID `${moderationId}:revoke` and the same `moderationId`.
- [ ] `apply('Mute', { endsAt })` and `apply('Repel', { endsAt })` add the mute role. On the first sweep at or after `endsAt`, the role is removed unless another active `Mute` or `Repel` for the target still holds it. The `Moderation` row is deleted and an `Unmute` history row is written.
- [ ] A `Repel` mute that ends while a `Mute` for the same target is still active leaves the role in place. The role is removed when the last of them ends.
- [ ] `apply('Repel')` without `endsAt` writes a `Repel` history row only. It creates no `Moderation` row and makes no Discord call.
- [ ] `apply('Ban')` without `endsAt` writes a `Ban` history row only. It creates no `Moderation` row. If an active temporary Ban exists for the target, that row is deleted with no revoke row, so the sweep cannot unban a permanent ban.
- [ ] A temporary Ban, Mute or Repel applied while an active row of the same action exists for the target replaces that row. The old row is deleted with no revoke row. The old apply history row stays.
- [ ] `apply('Softban')` writes one `Softban` history row. It creates no `Moderation` row and has no pending revoke. The `GuildBanAdd` and `GuildBanRemove` events that Discord fires for its ban and unban write no rows and no log entries.
- [ ] `apply('Softban')` on a target that is already banned (by the bot, temporary or permanent, or in the Discord UI) throws before any Discord call. No row is written, and the existing ban and its `Moderation` row are unchanged.
- [ ] `apply('Kick')` kicks the member and writes a history row. `apply('Warn')` writes a history row and makes no Discord call.
- [ ] `apply('Purge', { purgeMessages })` calls `purgeMessages` first. On success it writes one `Purge` history row and one log entry in `modLogs`, and the log entry shows the deleted count and any failed channels. If `purgeMessages` throws, nothing is written and the error reaches the caller.
- [ ] `apply` rejects a reason that is empty or longer than 512 characters before any Discord call.
- [ ] `apply('Unban')` and `apply('Unmute')` call Discord first. `Unmute` removes the mute role. Both calls are idempotent. They then write one revoke row for each active row they end, linked by `moderationId`. If no active row exists, they write a standalone row with `moderationId` null.
- [ ] `apply('Mute', { endsAt })` and `apply('Repel', { endsAt })` with an `endsAt` that is not in the future are rejected before any Discord call.
- [ ] `initialize` expires rows whose `endsAt` passed while the bot was offline, before the sweep starts. The sweep runs every `EXPIRY_SWEEP_INTERVAL`, so an expiry is at most one interval late.
- [ ] A failed expiry Discord call keeps the row active, and the retry is pushed to `RELEASE_RETRY_DELAY` later. Error 10026 (Unknown Ban) counts as success. Error 10007 (Unknown Member) counts as success for a role removal, because the member has left.
- [ ] A failed DB write does not undo the action. It is queued and retried every `SYNC_RETRY_INTERVAL`. Queued writes are idempotent (upsert by ID, delete by ID) and replay in order.
- [ ] A ban made outside the bot writes a `Ban` history row with `endsAt` null, with the audit log executor as moderator and the audit log reason. Any active temporary Ban row for that user is deleted with no revoke row.
- [ ] An unban made outside the bot writes an `Unban` history row with the audit log executor as moderator. It ends any active Ban row for that user, with a revoke row linked by `moderationId`.
- [ ] Bans and unbans made by the bot are not recorded a second time. The listeners skip audit log entries whose executor is the bot.
- [ ] When no matching audit log entry is found after `AUDIT_LOG_LOOKUP_ATTEMPTS` tries, nothing is recorded and a warning is logged.
- [ ] `getHistory` filters by `moderatorId`, `targetId`, `action`, `caseNumber`, and a date range (`from` inclusive, `to` exclusive). Results are newest first, and `take` is capped at 100. Soft-deleted rows are excluded unless `includeDeleted` is set.
- [ ] `deleteCase` on an active temporary case throws before any write or Discord call. The case must be ended first.
- [ ] `deleteCase` on a case that exists and is not active sets `deletedAt`, `deletedById` and `deleteReason` on its whole action group: its row and its linked revoke row, if any. Both rows stay in the table, their case numbers are not reused, and one log entry is sent. It does not reverse the Discord effect of the case.
- [ ] `deleteCase` on a case that is already deleted, or on an unknown case number, throws. Two concurrent deletes of the same case cannot both succeed.
- [ ] Every history row has a unique `caseNumber`, assigned in apply order. After a restart, the counter continues from the highest stored value. A replayed queue write keeps its original number.
- [ ] Adding a `ModerationAction` value without a `switch` case fails `pnpm typecheck`.

## 3. Locked decisions

The epic's locked decisions 1, 2, 7 to 10, and 13 to 18 apply. These are specific to this item:

1. **Discord first, then record.** If a Discord call throws, nothing is stored and the error goes to the caller (AGENTS.md error handling). The exception is expiry, where a failed call keeps the row active and retries (see acceptance criteria).
2. **Write order.** A new action writes its apply history row first, then the active `Moderation` row, so a crash never leaves an active row without its history. A revoke writes its revoke history row first, then deletes the active row. Because revoke row IDs are deterministic, a replayed revoke cannot duplicate a row.
3. **IDs are created in memory** with `crypto.randomUUID()`. Revoke rows use `${moderationId}:revoke`. Standalone rows use a random UUID. A temporary apply's history row and its active `Moderation` row share one ID, so a revoke's `moderationId` points at the apply row.
4. **Memory holds only active `Moderation` rows**, plus two pieces of retry state: a `releasing` guard, and a per-row `nextAttemptAt` that is set when an expiry fails. Revoked rows exist only in the DB history.
5. **Periodic sweep, not per-row timers.** A `setInterval` runs `expireDue` every `EXPIRY_SWEEP_INTERVAL` (60 seconds). It reads only the in-memory store, so it makes no DB call unless a row is due. Due rows are expired in order. Because the interval is short and fixed, the `setTimeout` limit of `2 ** 31 - 1` ms (about 24.8 days) never applies, and no timer needs re-arming after each change. With one guild, a linear scan over active rows is enough.
6. **The service makes no permission or hierarchy checks.** Those belong to the commands (items 3 and 4), through the shared target checks in `moderation/` (epic decision 7).
7. **Bot-initiated bans and unbans are not recorded twice.** `apply` writes the row itself. The audit log listeners skip any entry whose executor is the bot, so no suppression window is needed.
8. **Migration via `pnpm migrate:dev`.** No hand-written SQL.
9. **Single guild.** `initialize(guild)` stores the guild for the sweep and its callbacks. The bot runs in one guild.
10. **Case numbers come from memory.** Each history row gets `ModerationStore.nextCaseNumber()` when it is built. The counter is seeded from the highest stored case number at startup. The DB is SQLite and writes are queued, so the DB cannot assign the number. A crash can leave a gap, because queued rows are lost with the process.
11. **`Purge` receives its effect.** This item does not import the deletion engine from item 2. The caller passes `purgeMessages`, so the two items stay independent. The deleted count and failed channels go in the log entry, not in history, because history records the request.
12. **Log routing.** `Repel` entries go to `repelLogs`, which assistants can see. Every other action goes to `modLogs` (epic decision 17).
13. **Reasons are capped at 512 characters** (epic decision 18). `request-validation.ts` enforces the cap.
14. **Soft delete is the only change to an existing history row.** `deleteCase` sets `deletedAt`, `deletedById` and `deleteReason` on the action group: the row, and any revoke row whose `moderationId` points at it (epic decision 19). It creates no history row and changes no active row, so it is the one write path outside `commit`. It is a direct, conditional update rather than a queued write. The condition `deletedAt IS NULL` makes two concurrent deletes safe, and it means the update is not queued behind an insert that has not flushed yet.
15. **Deleting a case does not undo it.** A deleted `Ban` stays in force until someone runs `/unban`, and a deleted `Mute` keeps its role until `/unmute`. The deletion log says so in its details.

## 4. Data model

```prisma
enum ModerationAction {
  Ban
  Unban
  Mute
  Unmute
  Kick
  Warn
  Softban
  Repel
  Purge
}

// Active temporary actions. A row exists only while its revoke is pending.
model Moderation {
  id          String           @id
  action      ModerationAction
  targetId    String
  moderatorId String
  reason      String
  createdAt   DateTime
  endsAt      DateTime

  @@index([endsAt])
  @@index([targetId, action])
  @@map("moderation")
}

// Every apply and every revoke is one row. Only the delete fields change, on a soft delete.
model ModerationHistory {
  id           String           @id
  caseNumber   Int              @unique
  moderationId String?
  action       ModerationAction
  targetId     String
  moderatorId  String
  reason       String
  createdAt    DateTime
  endsAt       DateTime?
  deletedAt    DateTime?
  deletedById  String?
  deleteReason String?

  @@index([targetId, createdAt])
  @@index([moderatorId, createdAt])
  @@index([createdAt])
  @@index([moderationId])
  @@map("moderation_history")
}
```

| Column (`Moderation`) | Type               | Why                                                                             |
| --------------------- | ------------------ | ------------------------------------------------------------------------------- |
| `id`                  | String, PK         | UUID from memory (decision 3). The history rows link to it.                     |
| `action`              | `ModerationAction` | The action that is pending revoke: `Ban`, `Mute` or `Repel`.                    |
| `targetId`            | String             | The target's snowflake.                                                         |
| `moderatorId`         | String             | The moderator, or the bot's user ID for automated actions.                      |
| `reason`              | String             | Also sent as the Discord audit log reason.                                      |
| `createdAt`           | DateTime           | When the action was applied.                                                    |
| `endsAt`              | DateTime           | When the revoke is due. Required, because permanent actions have no active row. |

`ModerationHistory` has the same columns, plus `caseNumber` (`Int`, unique, see locked decision 10). It also has `moderationId` (nullable, links an apply and its revoke) and `endsAt` (nullable, copied from the apply row for display). The three `deleted*` columns are null until `deleteCase` soft-deletes the row (locked decision 14).

Action behaviour:

| Action    | Discord call at apply                                                                                 | Revoked by | Discord call at revoke                                                                                         |
| --------- | ----------------------------------------------------------------------------------------------------- | ---------- | -------------------------------------------------------------------------------------------------------------- |
| `Ban`     | `guild.bans.create`                                                                                   | `Unban`    | `guild.bans.remove`                                                                                            |
| `Unban`   | `guild.bans.remove`                                                                                   | —          | —                                                                                                              |
| `Mute`    | `guild.members.addRole` with `MUTE_ROLE_ID`                                                           | `Unmute`   | `guild.members.removeRole` with `MUTE_ROLE_ID`, unless another active `Mute` or `Repel` for the target remains |
| `Unmute`  | `guild.members.removeRole` with `MUTE_ROLE_ID`, ending every active `Mute` and `Repel` for the target | —          | —                                                                                                              |
| `Repel`   | `guild.members.addRole` with `MUTE_ROLE_ID`, only when `endsAt` is set. Without it, history only      | `Unmute`   | `guild.members.removeRole` with `MUTE_ROLE_ID`, under the same condition as `Mute`                             |
| `Kick`    | `guild.members.kick`                                                                                  | —          | —                                                                                                              |
| `Warn`    | none (the command sends the DM)                                                                       | —          | —                                                                                                              |
| `Purge`   | none, `purgeMessages` does the deletion                                                               | —          | —                                                                                                              |
| `Softban` | `guild.bans.create` with 1 day of messages deleted, then `guild.bans.remove`                          | —          | —                                                                                                              |

The startup query is `moderation.findMany({ orderBy: { endsAt: 'asc' } })`, served by the `endsAt` index.

After the schema change, run `pnpm prisma:generate`. Code imports the generated types and never redefines them: `ModerationAction` from `@generated/prisma/enums.js`, and the row types `Moderation` and `ModerationHistory` from `@generated/prisma/client.js`, the same way as `Tag` and `OptionKey`. Where a shape is a subset or a draft, it is derived with `Omit` or `Pick`.

## 5. Configuration

- `MUTE_ROLE_ID` is required. It is read with `requireEnv` into `roleIds.mute` in `src/env.ts`, so the bot fails at startup when it is unset. Every mute uses this role, so there is no fallback.
- `MOD_LOGS_CHANNEL_ID` is required. It is read with `requireEnv` into `channelIds.modLogs` in `src/env.ts`, like `REPEL_LOG_CHANNEL_ID`. Moderation log entries for every action except `Repel` are posted there (decision 12).
- Permissions: `ManageRoles` for mutes, and `ViewAuditLog` for recording outside bans and unbans. The bot's role in the guild must have both. The mute role must sit below the bot's highest role.
- `GatewayIntentBits.GuildModeration` is already in `baseIntents`, so `GuildBanAdd` and `GuildBanRemove` are delivered.

## 6. Files

```
prisma/schema.prisma                                         MODIFY  add ModerationAction, Moderation, ModerationHistory
prisma/migrations/<ts>_add_moderation/                       NEW     generated by pnpm migrate:dev
src/features/moderation/constants.ts                         NEW     sweep, duration and retry limits
src/features/moderation/types.ts                             NEW     record and request types
src/features/moderation/action-definitions.ts                NEW     one definition per action, and derived helpers (pure)
src/features/moderation/action-definitions.test.ts           NEW
src/features/moderation/request-validation.ts                NEW     checks a request against its action's definition (pure)
src/features/moderation/request-validation.test.ts           NEW
src/features/moderation/moderation-logs.ts                   NEW     log embed content (pure) and posting to the log channel
src/features/moderation/moderation-logs.test.ts              NEW
src/features/moderation/ban-audit.ts                         NEW     pick the matching audit log entry (pure)
src/features/moderation/ban-audit.test.ts                    NEW
src/features/moderation/moderation-store.ts                  NEW     in-memory store of active rows (pure)
src/features/moderation/moderation-store.test.ts             NEW
src/features/moderation/moderation-history-filter.ts         NEW     history filter to Prisma where clause (pure)
src/features/moderation/moderation-history-filter.test.ts    NEW
src/features/moderation/moderation-repository.ts             NEW     Prisma reads and writes
src/features/moderation/handlers.ts                          NEW     Discord calls for each effect, audit log lookup
src/features/moderation/moderation-service.ts                NEW     apply(), dispatch switch, expiry, write queue, history
src/features/moderation/events.ts                            NEW     GuildBanAdd and GuildBanRemove listeners
src/env.ts                                                   MODIFY  add required roleIds.mute (MUTE_ROLE_ID) and channelIds.modLogs (MOD_LOGS_CHANNEL_ID)
src/constants/channels.ts                                   MODIFY  add modLogs to ChannelTypeMap and EXPECTED_DISCORD_TYPE
src/common/events/index.ts                                   MODIFY  register the GuildBanAdd and GuildBanRemove events
src/features/ready/index.ts                                  MODIFY  await ModerationService.initialize(guild)
```

## 7. Module specs

### 7.1 `constants.ts`

```ts
export const EXPIRY_SWEEP_INTERVAL = 1 * MINUTE;
export const SYNC_RETRY_INTERVAL = 1 * MINUTE;
export const RELEASE_RETRY_DELAY = 5 * MINUTE;
export const SOFTBAN_DELETE_MESSAGE_SECONDS = 24 * 60 * 60;
export const MAX_DELETE_MESSAGE_SECONDS = 7 * 24 * 60 * 60;
export const MAX_REASON_LENGTH = 512;
export const UNKNOWN_BAN_ERROR_CODE = 10026;
export const UNKNOWN_MEMBER_ERROR_CODE = 10007;
export const AUDIT_LOG_LOOKUP_ATTEMPTS = 3;
export const AUDIT_LOG_LOOKUP_DELAY_MS = 1 * SECOND;
export const HISTORY_DEFAULT_TAKE = 25;
export const HISTORY_MAX_TAKE = 100;
```

`MINUTE` and `SECOND` come from the existing duration utilities.

### 7.2 `types.ts`

```ts
import type {
  Moderation,
  ModerationHistory,
} from '@generated/prisma/client.js';
import type { ModerationAction } from '@generated/prisma/enums.js';

export type ModerationRequest = {
  guild: Guild;
  targetId: string;
  moderatorId: string;
  reason: string;
  endsAt?: Date;
  deleteMessageSeconds?: number;
  purgeMessages?: () => Promise<PurgeResult>;
};

export type PurgeResult = {
  deleted: number;
  failedChannels: string[];
};

export type HistoryFilter = {
  moderatorId?: string;
  targetId?: string;
  caseNumber?: number;
  action?: ModerationAction;
  from?: Date;
  to?: Date;
  take?: number;
  skip?: number;
  includeDeleted?: boolean;
};

export type DeleteCaseRequest = {
  caseNumber: number;
  moderatorId: string;
  reason: string;
};
```

### 7.3 `action-definitions.ts`: per-action definitions

```ts
export type ModerationActionDefinition = {
  endsAt: 'required' | 'optional' | 'forbidden';
  endedBy: 'Unban' | 'Unmute' | null;
  logTitle: string;
  logColor: number;
};

export const moderationActionDefinitions: Record<
  ModerationAction,
  ModerationActionDefinition
>;

export const getRevocableActions = (
  revokeAction: 'Unban' | 'Unmute'
): ModerationAction[];

export const shouldRemoveMuteRole = (otherActiveMuteRows: number): boolean;
```

| Action    | `endsAt`    | `endedBy` | Meaning                                                 |
| --------- | ----------- | --------- | ------------------------------------------------------- |
| `Ban`     | `optional`  | `Unban`   | No `endsAt` is a permanent ban, stored in history only. |
| `Unban`   | `forbidden` | `null`    | Ends active `Ban` rows.                                 |
| `Mute`    | `required`  | `Unmute`  | Duration is required (decision 13).                     |
| `Unmute`  | `forbidden` | `null`    | Ends active `Mute` and `Repel` rows.                    |
| `Repel`   | `optional`  | `Unmute`  | Without `endsAt`, it records history and does not mute. |
| `Kick`    | `forbidden` | `null`    | Instant.                                                |
| `Warn`    | `forbidden` | `null`    | Instant.                                                |
| `Purge`   | `forbidden` | `null`    | Instant. The deletion is `purgeMessages`.               |
| `Softban` | `forbidden` | `null`    | Instant.                                                |

- `moderationActionDefinitions` is the one place that describes an action's data. Its type is `Record<ModerationAction, ...>`, so a new enum value with no entry fails `pnpm typecheck`. This is the same guarantee as the `never` check in the dispatch switch.
- `getRevocableActions(revokeAction)` derives from `endedBy`. `'Unban'` returns `['Ban']`, and `'Unmute'` returns `['Mute', 'Repel']`. Manual revokes use it to find the active rows they end.
- Expiry uses the same `endedBy` action. For `Unban`, the effect is `unbanUser`. For `Unmute`, it is the mute-role removal.
- `shouldRemoveMuteRole(otherActiveMuteRows)` returns `true` only when no other active `Mute` or `Repel` row for the target remains (decision 15). Expiry counts the rows excluding the one that is ending. Manual `Unmute` ends all of them first, so the count is zero and the role is removed.

Tests: every action has exactly one definition. `getRevocableActions('Unban')` is `['Ban']`, and `getRevocableActions('Unmute')` is `['Mute', 'Repel']`. `shouldRemoveMuteRole(0)` is `true`, and `shouldRemoveMuteRole(1)` is `false`.

### 7.4 `moderation-store.ts`: pure in-memory state

A class instance exported as a singleton (`ModerationStore`, same pattern as `TagsCache`). It has no Discord or Prisma imports.

| Method                                                         | Behaviour                                                                                                       |
| -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `load(records)`                                                | Replaces the contents with the active rows read from the DB.                                                    |
| `add(record)`                                                  | Stores the row.                                                                                                 |
| `remove(id)`                                                   | Removes the row and its retry state. Throws if the ID is unknown.                                               |
| `findActive(targetId, actions)`                                | The active rows for the target whose action is in `actions`.                                                    |
| `listDue(now)`                                                 | Rows whose effective due time (`max(endsAt, nextAttemptAt)`) is at or before `now`, and that are not releasing. |
| `deferRetry(id, at)`                                           | Sets `nextAttemptAt` for a row whose expiry failed.                                                             |
| `markReleasing(id)` / `clearReleasing(id)` / `isReleasing(id)` | Stops two expiries, or an expiry and a manual revoke, from running on the same row at once.                     |

The store also holds the case number counter. `seedCaseNumbers(highest: number)` sets the next number to `highest + 1`, and `nextCaseNumber(): number` returns the next number and advances the counter. The counter starts at 1. `has(id): boolean` reports whether an active row with that ID exists. `deleteCase` uses it, with the action's root ID (section 7.9), to refuse an action that is still active.

### 7.5 `moderation-history-filter.ts`: pure query builder

```ts
export const buildHistoryWhere = (filter: HistoryFilter): Prisma.ModerationHistoryWhereInput
export const clampHistoryTake = (take: number | undefined): number
```

- Each filter field maps to one condition. `caseNumber` is an exact match. `from` becomes `createdAt: { gte }`, and `to` becomes `createdAt: { lt }`. Both can be set together.
- `deletedAt: null` is added unless `includeDeleted` is true, so soft-deleted rows are hidden by default.
- `clampHistoryTake` returns `HISTORY_DEFAULT_TAKE` when `take` is missing, and caps it at `HISTORY_MAX_TAKE`.

### 7.6 `moderation-repository.ts`

- `loadActive(): Promise<Moderation[]>`
- `maxCaseNumber(): Promise<number>`: the highest `caseNumber` in `moderation_history`, or 0 when there are none.
- `upsertActive(record): Promise<void>`: upsert by `id`, writing every column.
- `deleteActive(id): Promise<void>`: `deleteMany` by `id`, so a missing row is not an error.
- `insertHistory(entry): Promise<void>`: upsert by `id`.
- `listHistory(filter): Promise<ModerationHistory[]>`: `findMany` with `buildHistoryWhere`, ordered by `createdAt` descending.
- `findHistoryByCaseNumber(caseNumber): Promise<ModerationHistory | null>`: includes deleted rows.
- `listActionRows(rootId): Promise<ModerationHistory[]>`: `findMany` where `id` or `moderationId` equals `rootId`, including deleted rows. These are the rows of one action group.
- `softDeleteActionRows(rootId, deletion): Promise<number>`: `updateMany` on the same rows, where `deletedAt` is null, setting `deletedAt`, `deletedById` and `deleteReason`. Returns the number of rows changed, so `0` means another delete won the race. One statement updates the whole group, so a partial delete cannot happen.

All queued writes are idempotent, so the queue can replay them. `softDeleteActionRows` is not queued (locked decision 14).

### 7.7 `handlers.ts`: Discord effects

One function per Discord call. Each takes a `guild`, a target ID, and a reason.

- `banUser(guild, targetId, reason, deleteMessageSeconds?)`: `guild.bans.create`.
- `unbanUser(guild, targetId, reason)`: `guild.bans.remove`. Discord error 10026 is rethrown, and the caller decides what it means.
- `isBanned(guild, targetId)`: `guild.bans.fetch`. Returns `false` on error 10026 and rethrows anything else. It checks Discord, so it also sees bans made outside the bot.
- `addMuteRole(guild, targetId, muteRoleId, reason)`: `guild.members.addRole`.
- `removeMuteRole(guild, targetId, muteRoleId, reason)`: `guild.members.removeRole`. Discord error 10007 (Unknown Member, the user has left) counts as success.
- `kickMember(guild, targetId, reason)`: `guild.members.kick`.
- `fetchBanAuditEntry(guild, kind, targetId)`: `guild.fetchAuditLogs` with `MemberBanAdd` for `Ban` or `MemberBanRemove` for `Unban`, then `pickBanAuditEntry`. Retries `AUDIT_LOG_LOOKUP_ATTEMPTS` times, `AUDIT_LOG_LOOKUP_DELAY_MS` apart, because the entry can appear after the gateway event. Returns `null` if none is found.

Softban is a `banUser` followed by an `unbanUser`, in the service. Warn has no handler.

`pickBanAuditEntry(entries, targetId)` is pure and lives in `ban-audit.ts`. It returns the newest entry whose target is `targetId`, or `null`.

### 7.8 `moderation-service.ts`: public API

```ts
export const ModerationService = {
  initialize(guild: Guild): Promise<void>;
  apply(action: ModerationAction, request: ModerationRequest): Promise<ModerationHistory>;
  getHistory(filter: HistoryFilter): Promise<ModerationHistory[]>;
  deleteCase(request: DeleteCaseRequest): Promise<ModerationHistory>;
  handleExternalBan(kind: 'Ban' | 'Unban', targetId: string): Promise<void>;
};
```

`apply` is the one entry point for every moderation command. Each slash command builds a `ModerationRequest` and calls `apply`, and nothing else. The command is the event, and `apply` is the function that handles it, the way `checkRules` handles a message in spam detection. For each call it does this, in order:

1. Looks up `moderationActionDefinitions[action]` and calls `assertRequestMatchesDefinition(action, request, new Date())` (section 7.9). This throws before any Discord call.
2. Runs the dispatch switch below. It makes the Discord effect and decides which active rows to add, replace or end.
3. Calls `commit` (section 7.11). It writes the history row, applies the active-row changes and sends the log entry.
4. Returns the history row written for this call.

**Typing.** There is one `ModerationRequest` type for every action. The rules that depend on the action (a duration is required, forbidden or optional, `deleteMessageSeconds` only applies to `Ban`, and `purgeMessages` is required for `Purge` and forbidden otherwise) are checked at runtime against the definition. A generic type per action was considered. It would add nine types, and it would still not make the command options safer, because each command already builds its request from typed options.

**Dispatch.** `apply` is an exhaustive `switch`:

```ts
switch (action) {
  case 'Ban':
    return request.endsAt
      ? applyTemporaryBan(request)
      : applyPermanentBan(request);
  case 'Unban':
    return applyUnban(request);
  case 'Mute':
    return applyMute(action, request);
  case 'Repel':
    return request.endsAt
      ? applyMute(action, request)
      : applyRepelWithoutMute(request);
  case 'Unmute':
    return applyUnmute(request);
  case 'Kick':
    return applyKick(request);
  case 'Warn':
    return applyWarn(request);
  case 'Purge':
    return applyPurge(request);
  case 'Softban':
    return applySoftban(request);
  default: {
    const unhandledAction: never = action;
    throw new Error(`Unhandled moderation action: ${unhandledAction}`);
  }
}
```

Adding an action means adding the enum value, its entry in `moderationActionDefinitions`, a handler, and a `case`. The `never` check and the `Record` type make `pnpm typecheck` fail until all three exist.

In the apply paths below, "write a history row", "insert the active row" and "delete the active row" each mean one `commit` call with the matching history draft and active-row change. Nothing else writes history, changes active rows, or logs.

**Apply paths:**

- `applyTemporaryBan`: `banUser`. Commit with `replaces` set to any active `Ban` row for the target, and `add` set to the new row.
- `applyPermanentBan`: `banUser`. Commit with `replaces` set to any active `Ban` row for the target. There is no `add`, so no active row is kept.
- `applyMute` (`Mute`, or `Repel` with `endsAt`): `addMuteRole`. Commit with `replaces` set to any other active row with the same action for the target, and `add` set to the new row. The role stays on, because the new row holds it.
- `applyRepelWithoutMute`: commit a `Repel` history row with `endsAt` null. No Discord call, and no active row. Existing active rows for the target are left alone.
- `applyUnban`: `unbanUser` (10026 is rethrown, so the command reports "not banned"). Then, for each active row from `getRevocableActions('Unban')`, commit a revoke row (`${row.id}:revoke`, `moderationId` = `row.id`) with `end` set to that row. If none exists, commit a standalone `Unban` row.
- `applyUnmute`: `removeMuteRole`. Then the same pattern as `applyUnban`, using `getRevocableActions('Unmute')`, so every active `Mute` and `Repel` for the target is ended.
- `applyKick`: `kickMember`, then commit a history row.
- `applyWarn`: commit a history row only.
- `applyPurge`: awaits `request.purgeMessages()`. If it throws, nothing is committed and the error reaches the caller. Otherwise it commits a `Purge` history row (no active row, `endsAt` null) with the request's reason, and passes `commit` a detail string with the deleted count and any failed channels. The deletion itself is not in `apply`, so this item does not depend on item 2.
- `applySoftban`: if `isBanned(guild, targetId)` is `true`, throw before any Discord call. The message tells the moderator the user is already banned, and nothing is changed. This covers bans the bot made (temporary or permanent) and bans made in the Discord UI, because the unban step would otherwise lift them early. Otherwise `banUser` with `SOFTBAN_DELETE_MESSAGE_SECONDS`, then `unbanUser`. Then commit a single `Softban` history row. No active row. Discord fires `GuildBanAdd` and `GuildBanRemove` for those two calls, and `handleExternalBan` stops on them because the bot is the audit log executor (step 2). So the softban produces one history row, not a `Ban` row and an `Unban` row.

**Expiry** (`expireDue`, run at startup and by the sweep):

1. For each row from `ModerationStore.listDue(now)`, mark it releasing.
2. Run the Discord effect of `row.action`'s `endedBy`. For `Unban`, call `unbanUser`, where error 10026 counts as success. For `Unmute`, call `removeMuteRole` only when `shouldRemoveMuteRole` returns `true` for the number of other active `Mute` and `Repel` rows for the target, excluding this row. Error 10007 counts as success. If `endedBy` is `null`, make no call. Any other error: clear releasing, `deferRetry(row.id, now + RELEASE_RETRY_DELAY)`, log, and continue with the next row.
3. Call `commit` with the `${row.id}:revoke` draft (action = `endedBy`, moderator = bot, reason `Expired`, `endsAt` null, `moderationId` = `row.id`) and `end` set to `row`. The history row and the log entry are written by `commit`.
   **Write-behind queue.** Writes are `{ kind: 'insertHistory' }`, `{ kind: 'upsertActive' }` and `{ kind: 'deleteActive' }`. Each is pushed to an in-memory queue, and a flush is started without being awaited. Flushes never overlap, and stop at the first failure. `setInterval(flush, SYNC_RETRY_INTERVAL)` retries after failures.

**Case numbers.** Every history row gets `caseNumber = ModerationStore.nextCaseNumber()` when it is built, before it is queued. A replayed `insertHistory` writes the same number, because the number is set once and upserts are by `id`.

**Sweep.** `setInterval(expireDue, EXPIRY_SWEEP_INTERVAL)` is started by `initialize`. `expireDue` is serialized the same way as the flush, so a sweep never overlaps another sweep or a flush's expiry work. A sweep that finds nothing due makes no DB call.

**`initialize(guild)`:**

1. Store the guild.
2. `ModerationStore.load(await repository.loadActive())`, then `ModerationStore.seedCaseNumbers(await repository.maxCaseNumber())`.
3. `await expireDue()`, so overdue rows are handled before the sweep starts.
4. `setInterval(expireDue, EXPIRY_SWEEP_INTERVAL)`.
5. `setInterval(flushWriteQueue, SYNC_RETRY_INTERVAL)`.

If the DB load fails, the error propagates to the `ready` handler, which logs it. The bot keeps running without the subsystem.

**`handleExternalBan(kind, targetId)`**, called by the `GuildBanAdd` and `GuildBanRemove` listeners:

1. Fetch the audit entry with `fetchBanAuditEntry`. If none is found, log a warning and stop. Nothing is recorded.
2. If the entry's executor is the bot, stop. The bot's own actions are recorded by the paths above, so recording them again would duplicate rows. This covers the `Ban` and `Unban` calls inside a `Softban` and every other action the bot takes. The lookup runs first, so for the bot's own actions it can take up to `AUDIT_LOG_LOOKUP_ATTEMPTS` tries. If the entry is late, step 1 logs a warning for an action that is already recorded. Nothing is written in that case.
3. If `kind` is `Ban`: remove any active `Ban` row for the target with no revoke, then write a `Ban` history row with `endsAt` null, the executor as moderator, and the audit reason (or `No reason given`).
4. If `kind` is `Unban`: if an active `Ban` row for the target is releasing, stop, because the expiry records it. Otherwise write an `Unban` history row with the executor as moderator. If an active `Ban` row exists, write a revoke row (`${row.id}:revoke`, `moderationId` = `row.id`), delete the row.

**`getHistory(filter)`** calls the repository with `clampHistoryTake` applied.

**`deleteCase(request)`** soft-deletes an action group: the case the moderator names, and its linked revoke row if it has one. A temporary action is two cases (its apply and its revoke), so deleting either one hides both. It is not part of `apply`, because it creates no row and has no Discord effect. It runs these steps in order, and each failing step throws before any write:

1. Reads the row with `findHistoryByCaseNumber`. Throws if there is none. Its action root is `actionRootId(row)` (section 7.9), and `listActionRows(root)` returns the group.
2. Calls `assertCaseDeletable(row, ModerationStore.has(root), request.reason)` (section 7.9). This refuses an active temporary action and an already deleted case.
3. Calls `softDeleteActionRows(root, deletion)`. If it returns `0`, another delete won the race, so it throws "already deleted".
4. Sends one log entry with `sendModerationLog({ record: row, endedRecord: null, detail })`, where `detail` is `Deleted by <@moderatorId>: <reason>`, then `Also hides case #<n>.` for the linked revoke row if there is one, then the sentence "This does not undo the Discord action." An error is caught and logged with the `moderation` logger, and it does not reject, because the deletion is already stored.
5. Returns the updated row.

Typing: `DeleteCaseRequest` has no target, so no target check and no Discord call apply to it. The permission check belongs to the command (item 3).

### 7.9 `request-validation.ts`: pure request checks

```ts
export const assertRequestMatchesDefinition = (
  action: ModerationAction,
  request: ModerationRequest,
  now: Date
): void;
```

`apply` calls this first, so a bad request never reaches Discord. It throws an `Error` whose message the command shows to the moderator. It throws when:

- `reason` is empty after trimming, or longer than `MAX_REASON_LENGTH` characters.
- `endsAt` is `required` for the action and missing, or `forbidden` for the action and present.
- `endsAt` is present and not after `now`.
- `purgeMessages` is missing for `Purge`, or present for any other action.
- `deleteMessageSeconds` is present and the action is not `Ban`, or it is outside `0` to `MAX_DELETE_MESSAGE_SECONDS`.

Tests: one case for each rule, and a valid request for each kind (a permanent `Ban`, a temporary `Ban`, a `Mute` with `endsAt`, a `Repel` without `endsAt`, a `Kick`, and a `Purge` with `purgeMessages`).

```ts
export const assertCaseDeletable = (
  caseRecord: ModerationHistory | null,
  isActive: boolean,
  reason: string
): void;
```

`deleteCase` calls this with `ModerationStore.has(root)` as `isActive`, where `root` is `actionRootId(row)`. It throws when:

- `caseRecord` is `null` (no case has that number).
- `caseRecord.deletedAt` is set (already deleted).
- `isActive` is `true`. The message says to end the action with `/unban` or `/unmute` first.
- `reason` is empty after trimming, or longer than `MAX_REASON_LENGTH` characters.

```ts
export const actionRootId = (row: ModerationHistory): string;
```

Returns `row.moderationId ?? row.id`. An apply row is its own root, and its revoke row points at it through `moderationId`.

### 7.10 `moderation-logs.ts`: log entries

```ts
export type ModerationLogEntry = {
  record: ModerationHistory;
  endedRecord: Moderation | null;
  detail: string | null;
};

export const buildModerationLogEmbed = (
  entry: ModerationLogEntry,
  botUserId: string
): EmbedBuilder;

export const sendModerationLog = (entry: ModerationLogEntry): Promise<void>;
```

- `buildModerationLogEmbed` is pure. The title is `Case #<caseNumber>: <logTitle>`, and the title and colour come from `moderationActionDefinitions[record.action]`. The fields are Target (`<@id>`), Moderator (`<@id>`, or `Automatic` when the moderator is the bot), Reason (verbatim), and Ends (`<t:unix:R>`, only when `endsAt` is set). When `detail` is set, a Details field shows it. When `endedRecord` is set, a field "Ended" names the ended action, its moderator, and when it started (`<t:unix:f>`).
- `sendModerationLog` posts the embed to `channelIds.repelLogs` when the action is `Repel`, and to `channelIds.modLogs` for every other action, both from `src/constants/channels.ts` (epic decision 17). Only `commit` calls it.

Tests: a permanent `Ban` has no Ends field. A temporary `Mute` shows Ends. A revoke with `endedRecord` shows the Ended field. A bot-moderated record shows `Automatic`. The title and colour match the definition, and the reason is shown unchanged. A `Purge` entry shows its detail.

### 7.11 `commit`: the single write path

`commit` is the only function that writes history rows, changes active rows and sends a log entry. `apply`, expiry and `handleExternalBan` all call it, so every history row is logged the same way. The one exception is `deleteCase`, which soft-deletes an existing row and sends its own log entry, without writing a row (locked decision 14).

```ts
type HistoryDraft = Omit<ModerationHistory, 'caseNumber' | 'createdAt'>;

type ActiveChanges = {
  add?: Moderation;
  replaces?: Moderation[];
  end?: Moderation;
};

commit(draft: HistoryDraft, changes?: ActiveChanges, detail?: string): Promise<ModerationHistory>
```

1. Build the `ModerationHistory` row from the draft, with `caseNumber = ModerationStore.nextCaseNumber()` and `createdAt = new Date()`.
2. Enqueue `insertHistory`. The history row goes first, so a crash never leaves an active row without its history.
3. For each record in `replaces`, call `ModerationStore.remove` and enqueue `deleteActive`. No history row is written for these, because the new row replaces them.
4. If `end` is set, call `ModerationStore.remove(end.id)` and enqueue `deleteActive`.
5. If `add` is set, call `ModerationStore.add(add)` and enqueue `upsertActive`.
6. Call `sendModerationLog({ record, endedRecord: changes?.end ?? null, detail: detail ?? null })`. An error is caught and logged with the `moderation` logger. It does not reject `commit`, because the history row and the active-row changes are already queued.
7. Return the history record.

Each `commit` writes at most one history row and sends at most one log entry.

### 7.12 `events.ts`

```ts
export const guildBanAddEvent = createEvent(
  { name: Events.GuildBanAdd },
  async (ban) => ModerationService.handleExternalBan('Ban', ban.user.id)
);

export const guildBanRemoveEvent = createEvent(
  { name: Events.GuildBanRemove },
  async (ban) => ModerationService.handleExternalBan('Unban', ban.user.id)
);
```

### 7.13 `ready/index.ts`

Add `await ModerationService.initialize(guild)` after `resolveChannels(guild)`. Wrap it in try/catch with the `moderation` logger, matching the other initializers.

## 8. Tests

- `action-definitions.test.ts`: every action has exactly one definition, `getRevocableActions` returns `['Ban']` for `Unban` and `['Mute', 'Repel']` for `Unmute`, and `shouldRemoveMuteRole` returns `true` for zero other rows and `false` for one or more.
- `request-validation.test.ts`: one case for each rule in section 7.9, and a valid request for each kind. `assertCaseDeletable` throws for an unknown case, an active action, a deleted case, and an empty or over-long reason, and passes otherwise. `actionRootId` returns the row's own ID for an apply row and its `moderationId` for a revoke row.
- `moderation-logs.test.ts`: the cases listed in section 7.10.
- `ban-audit.test.ts`: `pickBanAuditEntry` returns the newest matching entry, skips entries for other targets, and returns `null` when none match.
- `moderation-store.test.ts`:
  - `findActive` filters by target and action;
  - `listDue` includes `endsAt === now`, excludes releasing rows, and respects `nextAttemptAt`;
  - `remove` throws on an unknown ID;
  - `deferRetry` moves the due time forward;
  - the releasing guard works;
  - `nextCaseNumber` continues from `seedCaseNumbers` and never repeats.
- `moderation-history-filter.test.ts`: each filter maps to its condition, `caseNumber` is an exact match, `from` and `to` form a half-open range, an empty filter produces only `deletedAt: null`, `includeDeleted` removes that condition, and `take` is clamped.
- The service, repository and handlers have no unit tests. They wrap Discord and Prisma calls, and their logic is in the pure modules above. They are covered by the manual checks in section 9.

## 9. Verification

1. `pnpm migrate:dev` (name `add_moderation`), `pnpm prisma:generate`, `pnpm typecheck`, `pnpm lint`, `pnpm fmt:check`, `pnpm test`.
2. Dynamic check: add a temporary value to `ModerationAction` and confirm that `pnpm typecheck` fails until both `moderationActionDefinitions` and the `apply` switch have a `case` for it. Revert it.
3. In a test guild, with a temporary debug script that is not committed:
   - `apply('Ban', { endsAt: now + 1 min })`: the user is banned, a `moderation` row exists, and about a minute later the user is unbanned, the row is gone, and an `Unban` row with `${id}:revoke` exists.
   - Ban for 2 minutes, stop the bot, wait 3 minutes, start it. The user is unbanned during startup.
   - Ban for 1 hour, then unban in the Discord UI. An `Unban` row is written and the active row is removed.
   - Temporary Ban, then permanent Ban. The sweep does not unban the user later.
   - `apply('Mute', { endsAt })` adds the role. At expiry the role is removed, and the revoke row is written.
   - Start the bot with `MUTE_ROLE_ID` unset: startup fails with an env error.
   - Mute on a member who has left: the expiry gets 10007, treats it as success, and writes the revoke row.
   - `Mute` then `Repel` with `endsAt` on the same user: both rows are active, the role stays until the last of them ends, and then it is removed. Each row gets its own revoke row.
   - `Mute`, then `apply('Unmute')`: the role is removed, and one `Unmute` revoke row ends the `Mute`. A `Repel` that is still active is ended too.
   - Remove `ViewAuditLog` from the bot in a test guild: an external ban is logged as a warning and no row is written.
   - Ban someone from the Discord UI, then unban them from the UI: one `Ban` row and one `Unban` row, both with the moderator from the audit log.
   - `/softban` produces one `Softban` history row. Its gateway `Ban` and `Unban` events write no rows and no warning.
   - `/softban` on a user with an active temporary `/ban` (and on one banned from the Discord UI): the command reports that the user is already banned. The ban stays in place, and no row is written.
   - `/unmute` produces one history row, with no extra rows from the gateway events.
   - `fetchAuditLogs` returns the executor and reason for a ban made in the UI. Confirm this before relying on it.
   - Make the repository's `upsertActive` throw (temporary local change), then apply a Mute. Discord is updated, the error is logged, and the row is written after the change is reverted and within `SYNC_RETRY_INTERVAL`.
   - Every history row above posts exactly one embed to its log channel (`repelLogs` for `Repel`, `modLogs` otherwise). With the log channel missing or the post failing, the history row is still written, and the error is logged.
   - `apply('Purge', { purgeMessages })` in a test channel: one `Purge` history row and one embed in the mod-logs channel. With `purgeMessages` throwing, no row and no embed are written, and the error reaches the caller.
   - `apply` with an invalid request (for example, `Mute` with no `endsAt`, `Kick` with an `endsAt`, or a 513-character reason) throws before any Discord call.
4. `getHistory` filters by moderator, by target, by case number, and by a date range, and returns newest first. Soft-deleted rows are hidden unless `includeDeleted` is set.
5. Delete case, in a test guild, with a temporary debug script that is not committed:
   - `deleteCase` on a false `Warn`: the row has `deletedAt`, `deletedById` and `deleteReason`. It no longer appears in `/modlogs user`, it appears in `/modlogs case:<n>` as deleted, and the next `apply` gets the next case number, not this one.
   - `deleteCase` on a temporary `Ban` (case #5) after its expiry, so case #6 is its `Unban`: both cases are hidden from `/modlogs user`, and the log entry says "Also hides case #6". Running `deleteCase` on case #6 hides both cases the same way.
   - `deleteCase` on an active temporary `Ban` or `Mute`: it is refused with the message to run `/unban` or `/unmute`. The Discord state and the rows are unchanged.
   - `deleteCase` on a permanent `Ban` case: it succeeds, the user stays banned in Discord, and the log detail says the action was not undone.
   - Two `deleteCase` calls on the same case at once: exactly one succeeds, and the other throws "already deleted". Each deletion posts one log entry, and the second one is not posted.
   - `deleteCase` with an unknown case number, or with an empty reason: throws, with no write and no log entry.
   - With the log channel missing, `deleteCase` still stores the deletion and logs the error.

## 10. Out of scope

Commands (item 3), including `/purge`, the deletion engine (item 2), the repel migration (item 4), message logging (separate feature), moving spam detection's timeouts onto the service, and changes to the ban buttons. Moderation log posts are in scope for this item, because `commit` sends them.

## 11. Risks

- **Softban unban failure.** If the unban step fails after the ban succeeds, the user stays banned and no history row is written. The error reaches the command, which tells the moderator to unban manually. That manual unban is then recorded from the audit log, with the moderator as the executor.
- **Audit log lag or gaps.** The audit entry can appear a little after the gateway event. `fetchBanAuditEntry` retries, but if the entry never appears, the external ban or unban is logged as a warning and not recorded.
- **Revoke written after a cascade delete.** If an action's revoke row is queued after `deleteCase` has run on its action group, the revoke row is not hidden. The moderator can run `/delete-case` on the revoke's own case number to hide it. That works because the revoke's `deletedAt` is still null.
- **Deleted cases are still visible to whoever can read the DB.** Soft delete hides rows from `/modlogs`, but keeps them for audit. No purge job is specified here, so deleted rows stay until one is written.
- **Missing `ViewAuditLog` permission.** Without it, external bans and unbans are not recorded. The bot should log a clear warning at startup when it lacks the permission.
- **Mute role above the bot's highest role.** `addRole` and `removeRole` fail with a permissions error. The command reports the error, and no row is written.
- **Crash between writes.** The write order (history first) means a crash never leaves an active row without its history. A crash after a revoke row but before the active row delete is repaired at startup: the row is due, the Discord call gets 10026 or 10007, and the deterministic revoke ID upserts to the same row.
- **Concurrent applies on the same target.** Discord calls are async, but store updates run after the await in one synchronous block. The second apply therefore sees the first row and supersedes it, with no interleaving in memory.
