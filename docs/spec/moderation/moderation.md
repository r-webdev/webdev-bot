# Moderation — Epic: Replace Dyno Moderation

- **Epic issue:** TBD (child issues: one per item below)
- **Item specs:** `docs/spec/moderation/moderation.item-<n>.md`
- **Status:** draft

## 1. Goal

Move the moderation features we rely on Dyno for into webdev-bot, so that every moderation action runs through one service and shares one record of who did what to whom, why, and until when.

In scope:

1. The actions `Ban`, `Unban`, `Mute`, `Unmute`, `Kick`, `Warn`, `Softban` and `Repel`, all applied through `ModerationService`. `Mute` adds the mute role.
2. Automatically reverting temporary actions when they end (`Ban` → `Unban`, `Mute` and `Repel` → `Unmute`), including after a restart.
3. `/purge`, which deletes a user's messages across the **whole** server by default, and can narrow them by text, links or images.
4. A history of every action and every revoke, filterable by moderator, target, case number and date. It also records bans and unbans made outside the bot, from the audit log. A mistaken action can be soft-deleted with `/delete-case`, which hides its revoke row too. The rows are kept for audit.
5. Moving `/repel` onto the moderation suite, so repel uses moderation and moderation does not depend on repel. `/repel` is an assistant command with an optional mute. It is not a purge.

Out of scope for this epic: automod (spam detection stays where it is) and message logging (a separate feature).

## 2. How Dyno does it (reference behaviour)

| Feature  | Dyno behaviour                                                                                                                       | Our approach                                                                                                                                                                                                                                                                                              |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ban      | `ban <user> [duration] <reason>`; a duration makes it temporary. Dyno DMs the user before banning and posts an entry to the mod log. | `/ban user reason [duration] [delete_messages] [dm_user]`. The option names match the strings our ban buttons already produce (`/ban user:<id> reason:<label> duration:30d`), so those copy-paste commands start working with our bot.                                                                    |
| Temp ban | Dyno stores the expiry and unbans when it is reached.                                                                                | `ModerationService` (item 1): in-memory schedule, persisted via Prisma, reconciled on startup.                                                                                                                                                                                                            |
| Softban  | Ban, which removes recent messages, then unban right away. Used for hacked accounts.                                                 | `/softban user reason`. Uses Discord's `deleteMessageSeconds` on the ban, then unbans. Written to history as one `Softban` row, with no pending revoke. Refused if the target is already banned, because the unban would lift that ban.                                                                   |
| Unban    | `unban <user> [reason]`.                                                                                                             | `/unban user [reason]`. Removes the active `Moderation` row, if any, and writes an `Unban` history row.                                                                                                                                                                                                   |
| Purge    | `purge <count>` with filters (user, bots, links, images, matching text), **per channel**.                                            | `/purge user [look_back] [scope] [channel] [contains] [links] [images]` (item 3), backed by the server-wide deletion engine (item 2), which covers every text channel, thread and voice-text channel the bot can read. It is applied as a `Purge` action, so it writes one history row and one log entry. |

Discord constraints that shape the design:

- **Ban message deletion is server-wide and done by Discord.** `guild.bans.create(user, { deleteMessageSeconds })` removes up to 7 days of the user's messages in every channel and thread. Ban and softban use this instead of our own deletion engine.
- **Bulk delete** accepts at most 100 messages per call, and only messages younger than 14 days. Older messages have to be deleted one at a time.
- **Mutes are a role.** `Mute` and `Repel` add the `MUTE_ROLE_ID` role. Moderation never uses Discord's native timeout, so the 28-day cap does not apply. Discord does not remove the role when a mute ends, so the bot does. It needs `ManageRoles`, and the mute role must sit below the bot's highest role.
- **Ban moderators are only in the audit log.** `GuildBanAdd` and `GuildBanRemove` carry no moderator or reason. The bot reads `MemberBanAdd` and `MemberBanRemove` audit entries, which needs `ViewAuditLog`.

## 3. Current state

- `/repel` (`src/features/repel/repel.ts`) is an assistant command (the repel role, or `ModerateMembers`). It deletes the target's recent messages and mutes them for `timeout_duration` hours (0 to 24, default 1). A `timeout_duration` of 0 means no mute. It only looks at **cached** messages in `getPublicChannels(guild)`, which means `GuildText` channels that `@everyone` can view and post in. It misses threads, forum posts, announcement channels, voice-text chats, restricted channels, and any message that is not in the cache (startup prefetch keeps 100 messages per channel).
- The ban buttons (`src/features/ban-buttons/*`) only print a `/ban` or `/softban` command string for a moderator to paste into Dyno.
- Spam detection (`src/features/spam-detection/actions.ts`) applies its own timeouts and is not recorded anywhere.
- No ban, unban or `/purge` features exist, and moderation actions are not stored in the database.

## 4. Architecture

```
src/features/moderation/
  moderation-service.ts       item 1  ModerationService: apply(), history, expiry sweep, DB sync
  moderation-store.ts         item 1  in-memory store of active reversible actions (pure)
  moderation-repository.ts    item 1  Prisma reads and writes for Moderation and ModerationHistory
  handlers.ts                 item 1  Discord effect of each action
  action-definitions.ts       item 1  per-action definitions: revocation, expiry, log text (pure)
  message-deletion/           item 2  deleteUserMessages(): server-wide message deletion engine, shared by /purge and /repel
  commands/                   item 3  /ban /unban /softban /mute /unmute /kick /warn /purge /delete-case, and read-only /modlogs
src/features/repel/           item 4  thin command: ModerationService.apply('Repel') + deleteUserMessages
```

Dependency direction: commands, repel and (later) spam detection call into `moderation/`. Nothing in `moderation/` imports from `repel/` or `spam-detection/`.

## 5. Data model (summary; full detail in item 1)

Two tables. `Moderation` holds active reversible actions. `ModerationHistory` holds every action and every revoke.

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

  @@index([targetId, createdAt])
  @@index([moderatorId, createdAt])
  @@index([createdAt])
  @@index([moderationId])
  @@map("moderation_history")
}
```

- `Moderation`: only temporary, reversible actions are stored here. A row is deleted when its revoke is applied.
- `ModerationHistory`: append-only. Every apply and every revoke is a row. `moderationId` links a revoke to the action it ends. Filterable by `moderatorId`, `targetId`, `caseNumber` and date. Each row has a unique `caseNumber`, shown as `Case #n`.

- `userId` and `moderatorId` are Discord snowflakes stored as `String`, like the other tables.
- `id` is a UUID created in memory (`crypto.randomUUID()`), so a row has its ID before it reaches the DB.
- Revoke history rows get a deterministic ID (`${moderationId}:revoke`), so a retry after a crash cannot write a duplicate.

### Storage estimate

Measured on SQLite with the current `ModerationHistory` columns (including `caseNumber`, `moderationId`, `endsAt` and the three `deleted*` columns, which are null) and the indexes above, 100,000 history rows, after `VACUUM`:

| Reason length | File size | Per history row |
| ------------- | --------- | --------------- |
| ~60 chars     | 33.0 MiB  | ~346 B          |
| 512 chars     | 80.6 MiB  | ~845 B          |

The active `Moderation` table holds only pending temporary actions, so it stays small. 1,000 active rows add well under 1 MB.

Projection, assuming about 1.5 history rows per action. Instant actions write one row. Temporary actions write two, one for apply and one for the revoke. `/purge` and `/repel` each write one row per command, not per deleted message. The history table is append-only and has no retention limit:

| Actions per day | Rows per year | Storage per year (~0.35 KB/row) | Storage per year (~0.85 KB/row) |
| --------------- | ------------- | ------------------------------- | ------------------------------- |
| 5               | ~2,700        | ~0.9 MB                         | ~2.3 MB                         |
| 50              | ~27,000       | ~9.5 MB                         | ~23 MB                          |
| 500             | ~274,000      | ~95 MB                          | ~231 MB                         |

- Ten years at 50 actions per day is roughly 95–230 MB.
- Backups multiply the footprint by the number of retained copies.
- `reason` is capped at 512 characters (decision 18), the Discord audit-log limit. The 512-character column is the worst case.
- Query speed at millions of rows has not been measured. The listed filters are indexed.
- Soft-deleted rows (decision 19) still take their full space. Deletion adds three short fields to a row, so it does not shrink the table.

## 6. Items

Each item is one GitHub issue, one branch and one PR. Item 1 blocks items 3 and 4, and item 2 blocks items 3 and 4.

### Item 1 — Moderation service foundation

Spec: `moderation.item-1.md`.

- `Moderation` and `ModerationHistory` tables, the `ModerationAction` enum, and the migration.
- `ModerationService.apply(action, input)`: the single entry point. A `switch` over `ModerationAction` dispatches to one handler per action, with an exhaustive `never` check, so an action without a case fails to compile.
- Handlers for all nine actions. Applying Ban, Unban, Mute, Unmute or Kick calls Discord. `Mute` and `Repel` with an `endsAt` add the mute role. A Repel without one is recorded in history only. When a mute ends, the role is removed unless another mute is still active for the target (locked decisions 9 and 15). Softban is a ban followed by an unban. Warn has no Discord effect; its DM is sent by the command. Purge runs the deletion that `/purge` passes in as `purgeMessages`, then writes one history row.
- Expiry sweep: an in-memory `setInterval` every 60 seconds checks the active rows for `endsAt` (and retry times). A temporary action is revoked on the first sweep at or after `endsAt`, so it can be up to a minute late. Active rows are loaded from `Moderation` on startup, and overdue rows are revoked before the sweep starts.
- Write-behind persistence: memory is updated first, then the DB. Failed writes are queued and retried.
- `GuildBanAdd` and `GuildBanRemove` listeners: record bans and unbans made outside the bot, with the moderator and reason from the audit log (locked decision 14).
- History queries filter `ModerationHistory` by `moderatorId`, `targetId`, `caseNumber` and a date range. Every history row gets a case number.
- `deleteCase({ caseNumber, moderatorId, reason })`: soft-deletes a mistaken action (decision 19), which is the case and its linked revoke row. It refuses an active temporary action, and it does not undo the Discord effect.

**Acceptance:** `apply('Ban', { endsAt })` writes a `Moderation` row and a `Ban` history row. On the first sweep at or after `endsAt`, the service runs the Unban handler, deletes the row, and writes an `Unban` history row linked by `moderationId`. The same happens after a restart if `endsAt` passed while the bot was down. A history query filters by moderator, target, case number and date range.

### Item 2 — Server-wide message deletion engine

- `deleteUserMessages({ guild, userId, lookBack, scope, channelIds?, filter? })` returns `{ deleted, failedChannels, deletedMessages }` (the same shape repel logs today).
- **Default scope is `all`**: every text-based channel the bot can view and manage, meaning `GuildText`, `GuildAnnouncement`, voice and stage text chat, plus active threads from `guild.channels.fetchActiveThreads()`, including forum posts. Other scopes: `public` (the current `getPublicChannels` behaviour), `current` (one channel) and an explicit channel list.
- Messages are fetched from the API, not just the cache. Each channel is paged with `messages.fetch({ after: SnowflakeUtil.generate({ timestamp: cutoff }), limit: 100 })`, so only messages inside the lookback window are pulled.
- Messages younger than 14 days are removed with `bulkDelete`; older ones with `message.delete()`. Channels run with limited concurrency (5 at a time) to stay inside rate limits. If one channel fails, the others continue and the failure is reported.
- Deleted message IDs are removed from `cachedMessages`, as spam detection does today.
  **Acceptance:** `deleteUserMessages` removes a user's messages from a thread, a forum post, a staff-only channel and an uncached message. With `scope: current`, only the current channel is touched.

### Item 3 — Moderation commands

Each command is a thin wrapper over `ModerationService.apply`. Permission checks, target checks and duration parsing live in the command layer.

- `/ban user reason [duration] [delete_messages] [dm_user]`: requires `BanMembers` and the target check. Sends the DM **before** the ban, because the bot cannot reach the user once they share no server with it. `delete_messages` (0 to 7 days) becomes `deleteMessageSeconds`. No duration means a permanent ban, stored in history only.
- `/unban user [reason]` → `Unban`.
- `/softban user reason` → `Softban`.
- `/mute user reason duration` → `Mute`. Adds the mute role from `MUTE_ROLE_ID`. Duration is required. Requires `ModerateMembers` and `ManageRoles`.
- `/unmute user [reason]` → `Unmute`.
- `/kick user reason [dm_user]` → `Kick`.
- `/warn user reason` → `Warn`. Sends a DM. No Discord effect.
- `/purge user [look_back] [scope] [channel] [contains] [links] [images]`, restricted to members with `ManageMessages`, with a lookback of up to 7 days and a default of 24 h (locked decision 20). It calls `ModerationService.apply('Purge', { ..., purgeMessages })`, where `purgeMessages` runs `deleteUserMessages` (item 2) with the chosen scope and filters.
- **Filters** (`commands/purge-filter.ts`, pure and tested): `contains` is a case-insensitive substring match on the content. `links` matches an `http://` or `https://` URL in the content or in an embed. `images` matches an attachment with an `image/*` content type, or an embed with an image or thumbnail. Every filter that is set must match, and unset filters match everything. Dyno's `bots` filter is not included, because `/purge` targets one user.
- `/modlogs user [moderator] [action] [from] [to]`, or `/modlogs case:<n>`: a read-only lookup over `ModerationHistory`. Requires `ModerateMembers`. It makes no Discord call. Results are newest first, 10 per page, with `page` to move through them. `from` and `to` are `YYYY-MM-DD` dates in UTC, and `to` is exclusive. A case lookup returns one row, and it includes soft-deleted rows, marked with who deleted them, when, and why. User lookups hide them.
- `/delete-case case:<n> reason:<text>`: soft-deletes a mistaken action (decision 19). It hides the case and its linked revoke row, if there is one. Restricted to moderators. Posts one log entry, routed by the case's action.

- `duration` is parsed by a pure, tested parser that accepts `30m`, `12h`, `7d`, `2w`.
- Each action posts a log entry. `Repel` posts to `config.channelIds.repelLogs`, and every other action posts to `config.channelIds.modLogs` (decision 17).
- The ban buttons are unchanged. Their command strings now resolve to our commands. Having the buttons run the ban directly is a follow-up.

**Acceptance:** `/ban ... duration:1h` creates an active `Moderation` row, and the user is unbanned an hour later with an `Unban` history row. `/mute` expiry writes an `Unmute` history row and removes the role. `/warn` writes a history row only. The command strings from the ban buttons run as-is. `/purge user` removes a user's messages from a thread, a forum post, a staff-only channel and an uncached message. With `scope: current`, only the current channel is touched. With `contains` and `images` both set, only messages that match both are removed.

### Item 4 — Move repel onto the moderation suite

- Repel keeps its command name, its permission gate (the repel role or `ModerateMembers`) and its log embeds.
- Every `/repel` goes through `ModerationService.apply('Repel', ...)`, so it writes a `Repel` history row. When `mute_duration` is above 0 and the target is in the server, the call passes `endsAt`, which also writes a `Moderation` row and adds the mute role. When that mute ends, the service removes the role unless another mute is active, and writes an `Unmute` history row (locked decisions 9 and 15). A `mute_duration` of 0, a target outside the server, or a target that already has the mute role gives a history row with no mute.
- Message deletion goes through `deleteUserMessages`.
- **The default scope changes from cached public channels to `all`.** New optional options: `scope` (`all` | `public` | `current`) and `channel`, which restrict the deletion to one channel.
- **The `timeout_duration` option is renamed to `mute_duration`**, because a repel mute is now a mute, not a timeout. This changes the slash command's options, so `pnpm deploy` is needed, and any saved command using `timeout_duration` must be updated.
- Remove the repel-local `handleDeleteMessages`, `getTextChannels` and `handleTimeout`. Keep the `util.ts` checks that are still used, and move the generic target checks to `moderation/`.
- Spam detection could switch to `ModerationService.apply('Mute', ...)` in the same way. That is a separate follow-up, not part of this item.

**Acceptance:** `/repel` with no new options deletes the target's recent messages in a thread and a restricted channel. `scope: current` limits it to the current channel. With the default `mute_duration`, the mute appears in `moderation` as a `Repel` row and ends with an `Unmute` history row. With `mute_duration: 0`, only a `Repel` history row is written.

## 7. Locked decisions

1. **Memory holds runtime state; the DB makes it durable.** Every read at runtime comes from memory. Writes update memory first, then persist to the DB. If a DB write fails, the record is queued and retried. On startup, memory is filled from the DB before the expiry sweep starts.
2. **Two tables.** `Moderation` holds active reversible actions and its row is deleted on revoke. `ModerationHistory` is append-only, apart from the soft-delete fields (decision 19), and holds every apply and every revoke. Permanent bans have no active row, only history.
3. **Ban-time message removal uses Discord's `deleteMessageSeconds`**, not our deletion engine. Our engine (`deleteUserMessages`) is for `/repel` and `/purge`.
4. **Moderation never imports from repel.** Repel becomes a consumer of moderation.
5. **The default scope of `/purge` and `/repel` is the whole server.** Narrower scopes have to be chosen explicitly.
6. No new npm packages. Durations, UUIDs and diffs use built-ins and existing utilities.
7. **No actions on equal or higher members.** A moderator cannot act on a target whose highest role is equal to or above their own. Every command that applies a moderation action (ban, softban, mute, kick, warn, repel, purge) refuses such a target before calling `ModerationService.apply`. Because the service makes no permission checks, this rule is enforced in the shared target checks in `moderation/`.
8. **One entry point, one dispatch switch.** All actions go through `ModerationService.apply(action, input)`. Adding an action means adding a `ModerationAction` value, a handler, and a case in the switch. The exhaustive check makes TypeScript fail the build if a case is missing.
9. **Every temporary action's end is recorded.** When a temporary action ends (Ban → Unban, Mute or Repel → Unmute), the service writes a `ModerationHistory` row linked to the original apply by `moderationId`. When a mute ends, the service also removes the mute role, unless another mute is still active for the target (decision 15). A Repel without a mute is not temporary, so it has no `Moderation` row and no revoke.
10. **Automated actions use the bot's user ID as `moderatorId`.** This covers scheduled revokes and the startup reconciliation.
11. **`/repel` is not `/purge`.** `/repel` is an assistant command with an optional mute. It records a `Repel` action whether or not it mutes, and it uses the shared deletion engine. The word purge means `/purge` only.
12. **Case numbers are assigned in memory.** Every history row gets the next number in apply order, so `/modlogs case:<n>` finds one row. The number comes from a counter, not the DB, because the DB is SQLite and writes are queued (item 1, decision 10). A crash can leave a gap in the sequence, because queued rows are lost with the process.
13. **Mutes are role-based.** `Mute` and `Repel` always add the mute role from `MUTE_ROLE_ID`. Moderation mutes never use Discord's native timeout, so there is no 28-day cap. `MUTE_ROLE_ID` is required, and a mute is refused when it is missing. Duration is required for `Mute`, so every mute has an end.
14. **Bans and unbans made outside the bot are recorded from the audit log.** The `GuildBanAdd` and `GuildBanRemove` listeners read the audit log entry for the target. An entry made by the bot is skipped, because `apply` already recorded it. Any other entry is recorded with its moderator and reason. Without `ViewAuditLog`, these events are not recorded, and a warning is logged.
15. **A shared mute role is removed only when the last mute ends.** `Mute` and `Repel` share `MUTE_ROLE_ID`. When one mute ends, the role is removed only if no other active `Mute` or `Repel` row exists for the target. The ended row still gets its `Unmute` revoke row. `/unmute` removes the role and ends every active mute for the target.
16. **`/purge` is a `Purge` action.** Its message deletion is passed to `apply` as `purgeMessages`, so each `/purge` writes one `Purge` history row and one log entry, like every other action. The word purge still means `/purge` only (decision 11).
17. **Log channels depend on the action.** `Repel` entries stay in `repelLogs`, which assistants use. Every other action goes to a new `modLogs` channel, configured with `MOD_LOGS_CHANNEL_ID`. Both are required.
18. **Reasons are capped at 512 characters**, the Discord audit-log limit. An empty reason is rejected.
19. **Mistaken actions are soft-deleted.** `/delete-case case:<n> reason:<text>` sets `deletedAt`, `deletedById` and `deleteReason` on the case and on its linked revoke row, if it has one, so a temporary ban and its automatic unban disappear together. The rows are kept, so the case numbers are never reused and the deletion is auditable. Deleted rows are hidden from `/modlogs` and history queries, and only a case lookup shows them. An action that is still active cannot be deleted, so it must be ended first with `/unban` or `/unmute`. Deleting a case does not undo its Discord effect. Its log entry says so.
20. **`/purge` lookback is 24 h by default and 7 days at most.**
