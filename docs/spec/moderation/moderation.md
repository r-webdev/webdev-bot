# Moderation — Epic: Replace Dyno Moderation

- **Epic issue:** TBD (child issues: one per item below)
- **Item specs:** `docs/spec/moderation/moderation.item-<n>.md`
- **Status:** draft — open questions in section 8 need a maintainer decision

## 1. Goal

Move the moderation features we rely on Dyno for into webdev-bot, so that the moderation features run in one bot and share one record of who was sanctioned, by whom, why, and until when.

In scope:

1. Banning members (permanent, temporary, softban).
2. Automatically unbanning members when a temporary ban ends.
3. Purging a user's messages across the **whole** server.
4. Logging message deletions and edits.
5. A shared sanction subsystem (bans and timeouts) that holds state in memory and syncs to the database.
6. Moving `/repel` onto the moderation suite, so repel uses moderation and moderation does not depend on repel.

Out of scope for this epic: warnings, Dyno-style case numbers and `modlogs` lookups, automod (spam detection stays where it is), role-based mutes, and per-channel purge filters beyond the ones in item 2.

## 2. How Dyno does it (reference behaviour)

| Feature        | Dyno behaviour                                                                                                                                                                       | Our approach                                                                                                                                                                                                                         |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Ban            | `ban <user> [duration] <reason>`; a duration makes it temporary. Dyno DMs the user before banning and posts an entry to the mod log.                                                 | `/ban user reason [duration] [delete_messages] [dm_user]`. The option names match the strings our ban buttons already produce (`/ban user:<id> reason:<label> duration:30d`), so those copy-paste commands start working with our bot. |
| Temp ban       | Dyno stores the expiry and unbans when it is reached.                                                                                                                                | Sanction subsystem (item 1): in-memory schedule, persisted via Prisma, reconciled on startup.                                                                                                                                      |
| Softban        | Ban, which removes recent messages, then unban right away. Used for hacked accounts.                                                                                               | `/softban user reason`. Uses Discord's `deleteMessageSeconds` on the ban, then unbans. Not stored as an active sanction.                                                                                                              |
| Unban          | `unban <user> [reason]`.                                                                                                                                                             | `/unban user [reason]`. Releases the active sanction.                                                                                                                                                                                |
| Purge          | `purge <count>` with filters (user, bots, links, images, matching text), **per channel**.                                                                                            | Server-wide purge engine (item 2) covering every text channel, thread and voice-text channel the bot can read. Used by `/purge`, `/repel` and the ban commands.                                                                       |
| Message log    | Posts deleted messages (author, channel, content, attachments) and edits (before and after) to a log channel. A bulk delete is posted as one entry. Channels can be ignored. | Item 5: `MessageDelete`, `MessageUpdate` and `MessageBulkDelete` listeners post to a message-log channel. Edits are shown with the existing `toDiscordDiff`.                                                                          |

Discord constraints that shape the design:

- **Ban message deletion is server-wide and done by Discord.** `guild.bans.create(user, { deleteMessageSeconds })` removes up to 7 days of the user's messages in every channel and thread. Ban and softban use this instead of our own purge.
- **Timeouts are released by Discord.** The maximum is 28 days, and Discord lifts them when they end. We store them for the record, not to lift them ourselves.
- **Bulk delete** accepts at most 100 messages per call, and only messages younger than 14 days. Older messages have to be deleted one at a time.
- **`setTimeout` overflows above 2^31−1 ms (about 24.8 days).** A 30-day ban timer has to be clamped and checked again when it fires.
- **Delete and edit events for uncached messages** carry no content. Without `Partials.Message`, discord.js does not emit them at all.

## 3. Current state

- `/repel` (`src/features/repel/repel.ts`) times the user out and deletes their recent messages. It only looks at **cached** messages in `getPublicChannels(guild)`, which means `GuildText` channels that `@everyone` can view and post in. It misses threads, forum posts, announcement channels, voice-text chats, restricted channels, and any message that is not in the cache (startup prefetch keeps 100 messages per channel).
- The ban buttons (`src/features/ban-buttons/*`) only print a `/ban` or `/softban` command string for a moderator to paste into Dyno.
- Spam detection (`src/features/spam-detection/actions.ts`) applies its own timeouts and is not recorded anywhere.
- No ban, unban, purge or message-log features exist, and moderation actions are not stored in the database.

## 4. Architecture

```
src/features/moderation/
  sanctions/        item 1  SanctionService: in-memory store + DB sync + release scheduler
  purge/            item 2  purgeUserMessages(): server-wide message removal engine
  commands/         item 3  /ban /unban /softban /purge
  message-log/      item 5  delete / edit / bulk-delete listeners
src/features/repel/  item 4  thin command built on sanctions + purge
```

Dependency direction: commands, repel and (later) spam detection call into `moderation/`. Nothing in `moderation/` imports from `repel/` or `spam-detection/`.

## 5. Data model (summary; full detail in item 1)

The proposed table is named for what each row is: a sanction (a ban or a timeout) against one user.

```prisma
enum SanctionType {
  BAN
  TIMEOUT
}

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

| Requested field  | Column        | Note                                                                       |
| ---------------- | ------------- | -------------------------------------------------------------------------- |
| `release_time`   | `releaseAt`   | Nullable so a permanent ban can be stored (open question 1).               |
| `userid`         | `userId`      | Discord snowflake as `String`, like the other tables.                      |
| `reason`         | `reason`      |                                                                            |
| `actionAuthorId` | `moderatorId` | The moderator, or the bot's own ID for automated actions.                  |
| `incidentTime`   | `incidentAt`  | When the action was taken.                                                 |
| `actiontype`     | `type`        | Prisma enum `SanctionType`. Prisma schema enums are allowed (`OptionKey`); AGENTS.md only rules out TS `enum`. |
| (added)          | `id`          | UUID created in memory (`crypto.randomUUID()`), so a row has its ID before it reaches the DB. |
| (added)          | `releasedAt`  | Set when the sanction ends. Rows are kept for history instead of deleted (open question 2). |

## 6. Items

Each item is one GitHub issue, one branch and one PR. Item 1 blocks items 3 and 4, and item 2 blocks items 3 and 4. Item 5 does not depend on the others.

### Item 1 — Sanction subsystem foundation

Spec: `moderation.item-1.md`.

- `moderation_sanctions` table and migration.
- `SanctionService`: an in-memory store that holds runtime state, write-behind sync to the DB, hydration from the DB on startup, and a release scheduler.
- Applies and releases bans and timeouts through Discord. Later items call it; it adds no commands itself.
- On startup, unbans any temporary ban that expired while the bot was offline.
- `GuildBanRemove` listener: an unban done outside the bot releases the stored sanction.

**Acceptance:** a temporary ban recorded through the service is lifted on time, survives a restart, and is lifted at startup if it expired while the bot was down. A manual unban in Discord marks the row released.

### Item 2 — Server-wide purge engine

- `purgeUserMessages({ guild, userId, lookBack, scope, channelIds? })` returns `{ deleted, failedChannels, deletedMessages }` (the same shape repel logs today).
- **Default scope is `all`**: every text-based channel the bot can view and manage, meaning `GuildText`, `GuildAnnouncement`, voice and stage text chat, plus active threads from `guild.channels.fetchActiveThreads()`, including forum posts. Other scopes: `public` (the current `getPublicChannels` behaviour), `current` (one channel) and an explicit channel list.
- Messages are fetched from the API, not just the cache. Each channel is paged with `messages.fetch({ after: SnowflakeUtil.generate({ timestamp: cutoff }), limit: 100 })`, so only messages inside the lookback window are pulled.
- Messages younger than 14 days are removed with `bulkDelete`; older ones with `message.delete()`. Channels run with limited concurrency (5 at a time) to stay inside rate limits. If one channel fails, the others continue and the failure is reported.
- Purged message IDs are removed from `cachedMessages`, as spam detection does today.
- `/purge user [look_back] [scope] [channel]`, restricted to members with `ManageMessages`, with a capped lookback (open question 4).

**Acceptance:** a purge removes the user's messages from a thread, a forum post, a staff-only channel and an uncached message. With `scope: current`, only the current channel is touched.

### Item 3 — Ban, unban, softban commands

- `/ban user reason [duration] [delete_messages] [dm_user]`: requires `BanMembers` plus role-hierarchy checks (the repel target checks, made generic). Sends the DM **before** the ban, because the bot cannot reach the user once they share no server with it. Calls `SanctionService.ban`, with `deleteMessageSeconds` taken from `delete_messages` (0 to 7 days).
- `duration` is parsed by a pure, tested parser that accepts the Dyno-style values `30m`, `12h`, `7d`, `2w`. No duration means a permanent ban.
- `/unban user [reason]` calls `SanctionService.unban`.
- `/softban user reason` bans with 1 day of message deletion, unbans right away, and stores nothing as active.
- Each action posts an entry to the moderation log channel (`config.channelIds.repelLogs`, reused per project convention).
- The ban buttons are unchanged. Their command strings now resolve to our commands. Having the buttons run the ban directly is a follow-up.

**Acceptance:** `/ban ... duration:1h` bans the user and they are unbanned an hour later. `/ban` on a member with a higher role is refused. The command strings from the ban buttons run as-is.

### Item 4 — Move repel onto the moderation suite

- Repel keeps its command name, its permission gate (the repel role or `ModerateMembers`) and its log embeds.
- The timeout goes through `SanctionService.timeout`, so it is recorded. Message deletion goes through `purgeUserMessages`.
- **The default scope changes from cached public channels to `all`.** New optional options: `scope` (`all` | `public` | `current`) and `channel`, which restrict the purge to one channel.
- Remove the repel-local `handleDeleteMessages`, `getTextChannels` and `handleTimeout`. Keep `util.ts` checks that are still used, and move the generic target checks to `moderation/`.
- Spam detection could switch to `SanctionService.timeout` in the same way. That is a separate follow-up, not part of this item.

**Acceptance:** `/repel` with no new options deletes the target's recent messages in a thread and a restricted channel. `scope: current` limits it to the current channel. The timeout appears in `moderation_sanctions`.

### Item 5 — Message delete and edit logging

- New config `channelIds.messageLogs` (`MESSAGE_LOG_CHANNEL_ID`). This is a separate channel: message logs are high volume and would bury the moderation log (open question 3).
- `MessageDelete`: author, channel, sent time, content and attachment names, using discord.js builders and formatters.
- `MessageUpdate`: before and after content via `toDiscordDiff`. Skipped when the content did not change, for example embed unfurls.
- `MessageBulkDelete`: one entry with a `.txt` attachment of the cached contents. This covers purges done by the bot and by Discord.
- Ignored: bots, webhooks, messages in the message-log channel itself, and DMs.
- Uncached messages: v1 logs only cached messages and does **not** enable `Partials.Message`, because enabling it changes the message types every existing `MessageUpdate` and `MessageCreate` handler receives, spam detection included (open question 5).

**Acceptance:** deleting or editing a message in a public channel posts a log entry. A purge posts one bulk entry, not one entry per message.

## 7. Locked decisions

1. **Memory holds runtime state; the DB makes it durable.** Every read at runtime comes from memory. Writes update memory and arm the scheduler first, then persist to the DB. If a DB write fails, the record is marked unsynced and retried. On startup, memory is filled from the DB before the scheduler starts.
2. **One table for bans and timeouts**, told apart by `type`.
3. **Ban-time message removal uses Discord's `deleteMessageSeconds`**, not our purge engine. Our engine is for actions without a ban (repel, purge).
4. **Moderation never imports from repel.** Repel becomes a consumer of moderation.
5. **The default purge scope is the whole server.** Narrower scopes have to be chosen explicitly.
6. No new npm packages. Durations, UUIDs and diffs use built-ins and existing utilities.
7. **No sanctions on equal or higher members.** A member cannot sanction a target whose highest role is equal to or above their own. Every command that applies a sanction (ban, softban, timeout, repel, purge) refuses such a target before calling `SanctionService`. Because the service makes no permission checks, this rule is enforced in the shared target checks in `moderation/`.

## 8. Open questions

1. **Permanent bans.** Store them with `releaseAt = null` (recommended, so every ban has a record), or do not store them at all?
2. **History.** Keep released rows with `releasedAt` set (recommended, a base for a later `modlogs`), or delete rows when they are released?
3. **Log channels.** Reuse `repelLogs` for moderation actions and add only `MESSAGE_LOG_CHANNEL_ID` (recommended), or rename `repelLogs` to a general moderation log?
4. **`/purge` lookback cap.** Repel allows up to 3 h. Recommendation for `/purge`: up to 24 h by default and 7 days at most.
5. **Uncached deletions.** Accept that v1 logs only cached messages, or enable `Partials.Message` and harden the existing handlers in item 5?
6. **Timeouts over 28 days.** Reject them (recommended), or chain timeouts through the scheduler?
7. **Bans made outside the bot** (Discord UI, or Dyno during the migration): ignore them (recommended for v1), or record them using the audit log, which needs `ViewAuditLog`?
