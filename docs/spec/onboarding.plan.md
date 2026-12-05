# Onboarding: Implementation Plan

Implements [onboarding.md](onboarding.md). This plan is one **epic** with nine **child items**. Each child item is one feature that can be built, reviewed and merged on its own. When every child item is merged, the epic is done and the spec is implemented.

## How to use this plan

- Create one GitHub issue for the epic and one issue per child item. Each child issue links to the epic.
- Each child item has a Why, Scope, Acceptance criteria and Out of scope section. These become the body of its issue.
- One child item is one branch and one pull request (`feat/<issue-number>/<short-description>`).
- Every child item ships with unit tests for its pure logic. Business rules go in pure functions that take the current time as an argument, so they can be tested without Discord.
- Until the last child item is merged, nothing the member can see changes in production. Items that need a switch to stay hidden use the `onboarding` feature flag from item 1.

## Epic

**Title:** Onboarding: levels, tasks and dormancy

**Why:** Regulars are tired of newcomer noise. Onboarding keeps new members in a contained space, gives them a path to the rest of the server, and rewards members who stay. Moderators should not have to manage progression by hand.

**Done when:**

- Every child item below is merged.
- A new member goes 0, 1, 2, 3 on their own, following the spec.
- Dormancy, leaving and rejoining behave as the spec describes.
- Existing members have been migrated to their launch level.
- Moderators have configured channel permissions per level in Discord (not done by the bot).

## Child items at a glance

| #   | Child item                                  | Spec sections                                   | Depends on |
| --- | ------------------------------------------- | ----------------------------------------------- | ---------- |
| 1   | Level foundation: data, roles, configuration | Levels, Exempt members                          | none       |
| 2   | Activity tracking                           | Activity                                        | 1          |
| 3   | Rules agreement: level 0 to level 1         | Level 1                                         | 1          |
| 4   | Tasks and the `/onboarding` command         | Level 1: welcome message and tasks              | 2, 3       |
| 5   | Monthly evaluation: levels 2 and 3          | Level 2, Level 3, Monthly evaluation            | 2, 3       |
| 6   | Dormancy: weekly check and soft block       | Dormancy (steps 1 and 2)                        | 2, 3, 4    |
| 7   | Reactivation                                | Dormancy (steps 3 to 5)                         | 6          |
| 8   | Leaving and rejoining                       | Leaving and rejoining                           | 1, 2, 4    |
| 9   | Launch migration                            | Existing members at launch                      | 1, 5       |

```mermaid
flowchart LR
    I1["1 Foundation"] --> I2["2 Activity"]
    I1 --> I3["3 Rules agreement"]
    I2 --> I4["4 Tasks"]
    I3 --> I4
    I2 --> I5["5 Monthly evaluation"]
    I3 --> I5
    I2 --> I6["6 Dormancy"]
    I3 --> I6
    I4 --> I6
    I6 --> I7["7 Reactivation"]
    I1 --> I8["8 Leave and rejoin"]
    I2 --> I8
    I4 --> I8
    I1 --> I9["9 Launch migration"]
    I5 --> I9
```

Items 2 and 3 can be built in parallel. Items 4 and 5 can be built in parallel once 2 and 3 are merged. Item 6 also needs item 4, because dormancy clears completed tasks.

## Decisions for the whole epic

1. **GuildMembers intent.** The bot uses the GuildMembers intent. It receives join and leave events and can list all members. Item 1 adds the intent to the client in `src/index.ts`.
2. **Level 0 is a Discord role.** A new member receives it on join.
3. **Levels are cumulative.** A member at level N holds the roles for levels 0 to N. A level 3 member holds four roles. Moving up adds one role, losing level 3 removes one role, and a forced reset to level 0 removes the roles for levels 1 to 3 and keeps level 0.
4. **Names and configuration.** The rules channel name is still to be defined. Role IDs and channel IDs go into `src/env.ts` (item 1 lists the full set).
5. **Dormancy survives a short absence.** The dormant flag is part of the member progress record, so it is kept and restored when a member rejoins within seven days (item 8). The soft block simply triggers again on the member's next message. A member who returns after seven days has no record left and starts as a new joiner, not dormant.

## Implementation conventions

These apply to every child item.

- All feature code lives in `src/features/onboarding/`. New events are created with `createEvent` and registered in `src/common/events/index.ts`; new slash commands with `createSlashCommand` and registered in `src/common/commands/index.ts`.
- Buttons go through the persistent button dispatch: `registerButtonSubmitInteraction` from `src/common/interactions/button-interaction.ts`, reached from the `interactionCreate` event. Custom IDs are built with `customId()` from `src/util/custom-id.ts`; the first segment is the command name, so all onboarding buttons live under the `onboarding` prefix, e.g. `onboarding:agree` and `onboarding:reactivate:<userId>`, and one button handler switches on the second segment. No in-memory collectors.
- Database access uses the `prisma` client exported from `src/db/prisma.ts`. The schema is `prisma/schema.prisma` (SQLite); each table is snake_case via `@@map`, and each child item that adds a table adds its own migration (`pnpm migrate:dev`).
- Scheduled jobs use the existing `node-cron` dependency with `{ timezone: 'UTC' }`, started from the `ready` event in `src/features/ready/index.ts`, the same way `initializeShowcaseDigestScheduler()` is.
- Log lines use `logToChannel` from `src/util/channel-logging.ts` to the configured log channel.
- Time constants come from `src/constants/time.ts` (`MINUTE`, `DAY`, `WEEK`); long texts are clamped with `clampText` from `src/util/text.ts` against the 2000-character Discord message limit.
- Moderator checks use `isUserModerator` from `src/util/member.ts`.
- Every onboarding handler first checks `config.onboarding.enabled`.

---

## 1. Level foundation: data, roles, configuration

**Why:** Every other item reads or changes a member's level. This item builds the shared base and changes nothing visible to members.

**Scope:**

- Data: one new Prisma model `MemberProgress`, mapped to the `member_progress` table, plus its migration. Columns: `userId` (string, primary key), `level` (int, default 0), `lastActivityAt` (nullable datetime), `lastEvaluatedAt` (nullable datetime), `dormant` (bool, default false), `leftAt` (nullable datetime), `createdAt` (datetime, default now). Roles are not stored in the database; Discord is the source of truth for roles.
- Config: in `src/env.ts`, replace the stub's `onboarding: { channelId, roleId }` block with `config.onboarding.enabled` (env `ONBOARDING_ENABLED`, string `'true'` only at launch) and:
  - `config.onboarding.roleIds`: `level0`, `level1`, `level2`, `level3` (env `ONBOARDING_LEVEL_0_ROLE_ID` … `ONBOARDING_LEVEL_3_ROLE_ID`) and `vcRegular` (env `ONBOARDING_VC_REGULAR_ROLE_ID`, used by item 9).
  - `config.onboarding.channelIds`: `rules`, `botCommands`, `introduction`, `memes`, `realLife`, `lounge`, `logs` (env `ONBOARDING_RULES_CHANNEL_ID`, `ONBOARDING_BOT_COMMANDS_CHANNEL_ID`, `ONBOARDING_INTRODUCTION_CHANNEL_ID`, `ONBOARDING_MEMES_CHANNEL_ID`, `ONBOARDING_REAL_LIFE_CHANNEL_ID`, `ONBOARDING_LOUNGE_CHANNEL_ID`, `ONBOARDING_LOG_CHANNEL_ID`).
  - All values are optional so the bot still starts with the flag off; the launch checklist (item 9) verifies they are all set before enabling.
- Delete the stub files `src/features/onboarding/index.ts` and `src/features/onboarding/component.ts` (the stub command carries the `@ts-expect-error` placeholders and is not registered in `src/common/commands/index.ts`, so deleting it changes nothing in production; a real command comes in item 4).
- `src/index.ts`: add `GatewayIntentBits.GuildMembers` to `intents`.
- New file `src/features/onboarding/level.ts` with the pure level function `nextLevel(current: Level, event: LevelEvent): Level`, where `Level = 0 | 1 | 2 | 3` and `LevelEvent` is one of `agree`, `activity-requirement-met`, `activity-requirement-not-met`, `forced-reset`. Transitions: `agree` 0 to 1; `activity-requirement-met` 1 to 2 and 2 to 3; `activity-requirement-not-met` 3 to 2; `forced-reset` anything to 0; everything else unchanged. One level at a time, strictly in order, never skips.
- New file `src/features/onboarding/roles.ts` with `applyLevelRoles(member, target: Level)`: makes the member hold exactly the level roles `level0`…`target` from `config.onboarding.roleIds`, adding missing ones via `addRoleToUser` from `src/util/add-role-to-user.ts` and removing level roles above the target. Idempotent; never touches channel permission overwrites.
- New file `src/features/onboarding/exemptions.ts` with pure rules: `isExemptFromLevels(user)` — bots are never given a level; `isExemptFromDormancy(member, moderatorRoleIds)` — bots and moderators are never dormant.
- New file `src/features/onboarding/member-events.ts`, registered in `src/common/events/index.ts`: a `GuildMemberAdd` listener (flag on, non-bot: upsert the `member_progress` row with level 0 and call `applyLevelRoles(member, 0)`) and a `GuildMemberRemove` listener (flag on: set `leftAt` to now; restore and cleanup logic is item 8).
- Tests `level.test.ts` and `exemptions.test.ts` next to their modules.

**Acceptance criteria:**

- With the flag off, the bot does nothing onboarding related.
- With the flag on, a new member gets the level 0 role on join; a bot gets nothing.
- A member at level N holds exactly the roles for levels 0 to N; applying a level removes roles above it.
- The level function never skips a level and only goes down from 3 to 2 or by a forced reset to 0.
- The role applier is idempotent: applying the same level twice changes nothing.
- Unit tests cover the level function and the exemption rules.

**Out of scope:** granting any level above 0, activity, commands, backfilling existing members.

## 2. Activity tracking

**Why:** Levels 2 and 3 and dormancy all depend on knowing which days a member was active.

**Scope:**

- Data: one new Prisma model `ActivityDay`, mapped to the `activity_days` table, plus its migration. Columns: `userId` (string), `date` (string, `YYYY-MM-DD` in UTC — a string keeps day keys and month grouping simple in SQLite), composite primary key `(userId, date)`.
- New file `src/features/onboarding/activity.ts` with pure helpers, all taking the date/time as an argument: `utcDayOf(date)` returning `YYYY-MM-DD`; `activeDaysInMonth(days, year, month)`; `meetsMonthlyActivity(days, now, minDays)` — true only when each of the 3 calendar months before the current month of `now` has at least `minDays` active days; the current month is never counted.
- New file `src/features/onboarding/activity-events.ts`, registered in `src/common/events/index.ts`, all gated on the flag and skipping bots and dormant members (their message is deleted, see item 6): `MessageCreate` and `ThreadCreate` record an activity; `VoiceStateUpdate` records one only when joining a channel (`oldState.channelId === null && newState.channelId !== null`) — leaving or moving inside voice adds nothing.
- `recordActivity(userId, date)`: upsert on the `(userId, date)` key (idempotent — ten messages in one day produce one row) and set `lastActivityAt` on the member's `member_progress` row.
- Test file `activity.test.ts` next to `activity.ts`.

**Acceptance criteria:**

- Ten messages on one day produce one row.
- Days and months are UTC, including around midnight and month boundaries.
- Joining a voice channel counts; staying in it does not add more.
- The "at least N days in each of the last 3 months" helper rejects 36 days packed into two months. Tests cover this case and the year boundary (January looks at October to December).
- The current month is never counted.

**Out of scope:** granting levels from activity (item 5), dormancy (item 6).

## 3. Rules agreement: level 0 to level 1

**Why:** Agreeing to the rules is the only requirement for level 1, and it opens general chat, voice and attachments.

**Scope:**

- New file `src/features/onboarding/agree.ts`:
  - `buildAgreeMessage()` — the rules text plus one button with custom ID `onboarding:agree` (built with `customId('onboarding', 'agree')`). Reused by item 7 inside the dormant thread.
  - One button handler registered with `registerButtonSubmitInteraction({ commandName: 'onboarding', ... })`, switching on the second custom ID segment; the `agree` branch is `handleAgree(interaction)`.
  - `handleAgree` — if the member's `level` is not 0, reply ephemeral and change nothing; if 0, set `level: 1` on the `member_progress` row, call `applyLevelRoles(member, 1)`, and post the public welcome message in the same channel (ping the member, welcome them, tell them to go to #bot-commands and run `/onboarding`). The updated level row is the record item 4 uses for the "Agree to the rules" task.
  - A small pure `canAgree(level)` helper, tested in `agree.test.ts`.
- Because dispatch goes through `interactionCreate`, the button survives restarts — no in-memory collector.
- The rules message itself (rules text + agree button) is posted in the rules channel (`config.onboarding.channelIds.rules`) and pinned as part of the launch checklist in item 9.

**Acceptance criteria:**

- Pressing agree at level 0 gives level 1 and posts the welcome message.
- Pressing it at any other level changes nothing.
- The button still works after a bot restart (no in-memory collector).
- The action is recorded so item 4 can check off "Agree to the rules".

**Out of scope:** the task list and `/onboarding` command (item 4), reactivation thread (item 7).

## 4. Tasks and the `/onboarding` command

**Why:** Tasks motivate newcomers to take part. They have no rewards and gate nothing, except that "Agree to the rules" is marked required.

**Scope:**

- Data: one new Prisma model `CompletedTask`, mapped to the `completed_tasks` table, plus its migration. Columns: `userId` (string), `taskId` (string), `completedAt` (datetime, default now), composite primary key `(userId, taskId)`.
- New file `src/features/onboarding/tasks.ts`:
  - `TaskId` union: `agree-to-rules`, `run-onboarding`, `introduce-yourself`, `share-a-hobby`, `say-hi`, `post-a-meme`.
  - `TaskEvent` union: `agree`; `onboarding-command` with `channelId`; `message` with `channelId`, `hasAttachment`, `content`.
  - `taskDefinitions` — one entry per task with `id`, `label`, `required` (`agree-to-rules` is the only required one) and a pure `check(event)`. Adding a task later is one entry.
  - Checks: `agree-to-rules` on an `agree` event; `run-onboarding` when `channelId` equals `config.onboarding.channelIds.botCommands`; `introduce-yourself` in the introduction channel with `followsIntroductionTemplate(content)` true; `share-a-hobby` in the real-life channel; `say-hi` in the lounge channel; `post-a-meme` in the memes channel with `hasAttachment` true.
  - `followsIntroductionTemplate(content)` — pure check that each heading of the introduction template (kept as a constant in `tasks.ts`, the same text pinned in #introduction) appears in the message.
- `completeTask(userId, taskId)` — upsert on the `(userId, taskId)` key, so a task is completed at most once.
- Wiring: the `MessageCreate` listener from item 2 also converts each message into a `message` TaskEvent and runs every task check; the `/onboarding` command handler emits the `onboarding-command` event. Both run from the moment a member joins and at all times.
- `src/features/onboarding/index.ts` — the real `onboardingCommand` (`name: 'onboarding'`), registered in `src/common/commands/index.ts`. It completes `run-onboarding` only when run in #bot-commands, then replies ephemeral with the task list rendered as markdown checkboxes (`- [x]` / `- [ ]`), required tasks marked, read from `completed_tasks`. Available at every level.
- Test file `tasks.test.ts`: one test per task check plus the template check.

**Acceptance criteria:**

- Tasks completed before the member first runs `/onboarding` are already checked off.
- `/onboarding` outside #bot-commands still replies, but does not complete its own task.
- A message without an attachment in #memes does not complete the meme task.
- A message in #introduction that does not follow the template does not complete the introduce yourself task.
- A task is completed at most once. Tests cover each task check as a pure function.

**Out of scope:** clearing tasks on dormancy (item 6) and keeping them across a rejoin (item 8).

## 5. Monthly evaluation: levels 2 and 3

**Why:** Levels 2 and 3 reward members who stay, and moderators should not manage this by hand.

**Scope:**

- New file `src/features/onboarding/evaluate.ts` with the pure decision function `evaluateMember({ level, activeDays, now }): Level` — level 1 with `meetsMonthlyActivity(activeDays, now, 12)` becomes 2; level 2 with `meetsMonthlyActivity(activeDays, now, 21)` becomes 3; level 3 without the 21-day requirement returns to 2; anything else is unchanged. At most one level per call.
- New file `src/features/onboarding/jobs.ts` with `initializeOnboardingJobs()`, started from the `ready` event. It registers the monthly job as `cron.schedule('0 0 1 * *', runMonthlyEvaluation, { timezone: 'UTC' })` (00:00 UTC on the 1st of each month).
- `runMonthlyEvaluation()` — loads `member_progress` rows with level 1–3 and `leftAt: null`, skips bots, and skips members whose `lastEvaluatedAt` falls on the same UTC day as now (same-day re-runs change nothing). For each remaining member it loads their `activity_days`, calls `evaluateMember`, and on a change updates the row, calls `applyLevelRoles`, and logs one line via `logToChannel` to `config.onboarding.channelIds.logs`. It sets `lastEvaluatedAt = now` on every evaluated member, so a hand re-run on a later day catches up after a missed run.
- Test file `evaluate.test.ts` with fixed dates.

**Acceptance criteria:**

- A member who qualifies for both 2 and 3 gets level 2 now and level 3 on the next run (the next month, or a hand re-run on a later day). Running the job twice on the same day still grants only one level, because of `lastEvaluatedAt`.
- Level 2 is never lost for low activity.
- On April 1st the job reads January, February and March.
- Reaching level 2 takes at least 3 months and level 3 at least 4, shown by tests on the pure decision function with fixed dates.
- The evaluation is a pure function; the job only fetches members and applies the result.

**Out of scope:** dormancy, the launch migration (item 9).

## 6. Dormancy: weekly check and soft block

**Why:** A long-quiet account can be taken over and used for scams. Members at levels 0 and 1 who have been inactive for 90 days lose the ability to write.

**Scope:**

- New file `src/features/onboarding/dormancy.ts` with pure checks: `utcDaysBetween(from, to)` (whole UTC days, time of day ignored) and `shouldBecomeDormant(lastActivityAt, createdAt, now)` — dormant when `utcDaysBetween(lastActivityAt ?? createdAt, now) >= 90`. `createdAt` is the fallback for members who were never active.
- Weekly job in `jobs.ts`: `cron.schedule('0 0 * * 1', runDormancyCheck, { timezone: 'UTC' })` (Mondays 00:00 UTC). `runDormancyCheck()` loads `member_progress` rows with level 0–1, `dormant: false`, `leftAt: null`; skips bots and moderators via `isExemptFromDormancy`; for each member passing `shouldBecomeDormant`: set `level: 0, dormant: true`, call `applyLevelRoles(member, 0)`, and delete the member's `completed_tasks` rows (`deleteMany` by `userId`) — hence the dependency on item 4. Members at level 2 or above are never checked.
- Soft block in the `MessageCreate` listener (item 2's file, extended here): if the author's row has `dormant: true`, do not record activity; instead delete the message, time the member out for `10 * MINUTE`, open a private thread in the same channel named `reactivate-<userId>` (`ChannelType.PrivateThread`, `invitable: false`, then add the member to the thread), and post the dormancy explanation, the deleted message text clamped/split to the 2000-character limit via `clampText`, and the reactivate button with custom ID `onboarding:reactivate:<userId>` (handled in item 7). If the bot's highest role is not above the member's, skip the timeout and log the error via `logToChannel` instead of crashing.
- Test file `dormancy.test.ts`.

**Acceptance criteria:**

- A member inactive for 89 days is untouched; at 90 they become dormant.
- Time of day is ignored in the 90 day check.
- A dormant member can read but cannot write: the message is deleted every time.
- The deleted text appears in the thread, including long messages (split or truncated within Discord limits, with a test for the limit).
- Level 2 and 3 members, bots and moderators are never made dormant.

**Out of scope:** the reactivate button handler and the rules re-agree (item 7).

## 7. Reactivation

**Why:** A dormant member needs a clear way back, and moderators need to be able to do it for them.

**Scope:**

- New file `src/features/onboarding/reactivate.ts`:
  - The `reactivate` branch of the `onboarding` button handler: custom ID `onboarding:reactivate:<userId>`; the handler allows only `interaction.user.id === userId`.
  - `reactivateMember(member)` — shared by the button and the moderator command: if the row is not `dormant`, change nothing (callers reply "not dormant"); otherwise remove the timeout (`member.timeout(null)`), set `dormant: false` and `lastActivityAt: now`. The level stays 0, and activity before reactivation is not counted retroactively because items 2 and 6 never recorded it.
  - After reactivation, post in the same thread: a ping to the member, the rules text, and the agree button from item 3's `buildAgreeMessage()`, so agreeing in the thread runs the same `handleAgree` and grants level 1.
- Moderator command `/reactivate` with a required `user` option, in the same file and registered in `src/common/commands/index.ts`, guarded by `isUserModerator(getCommandUser(interaction), interaction)`. It calls the same `reactivateMember` for any member and posts the rules + agree button into the existing `reactivate-<userId>` thread when that thread is found.
- Test file `reactivate.test.ts`: the not-dormant no-op and the custom ID round-trip via `parseCustomId`.

**Acceptance criteria:**

- Pressing the button removes the timeout and the dormant flag, and posts the rules and agree button in the thread.
- The button works only for the member the thread belongs to; a moderator can use the command for anyone.
- Agreeing in the thread brings the member to level 1, as in item 3.
- Reactivating a member who is not dormant gives a clear message and changes nothing.

**Out of scope:** changing the dormancy rules (item 6).

## 8. Leaving and rejoining

**Why:** A member who leaves briefly should not lose their progress, but old data must not live forever.

**Scope:**

- New file `src/features/onboarding/leaving.ts` with the pure helper `isWithinRejoinWindow(leftAt, now)` — true when `utcDaysBetween(leftAt, now) <= 7` (item 6's `dormancy.ts` provides `utcDaysBetween`).
- Rejoin path in the `GuildMemberAdd` listener (`member-events.ts` from item 1): if a `member_progress` row exists with `leftAt` set and `isWithinRejoinWindow(leftAt, now)` is true, clear `leftAt` and call `applyLevelRoles(member, row.level)` — level, activity days, completed tasks and the dormant flag all stay in the row, so they are restored as they were. If `leftAt` is older than 7 days (cleanup missed), delete the row and run the item 1 new-joiner path instead. No row → new-joiner path.
- Dormant on rejoin: the dormant flag stays set, so item 6's soft block fires on the member's next message and opens a new `reactivate-<userId>` thread if the old one is gone. A member returning after 7 days has no row and starts at level 0, not dormant.
- Daily cleanup job in `jobs.ts`: `cron.schedule('0 3 * * *', runLeaveCleanup, { timezone: 'UTC' })`. `runLeaveCleanup()` deletes `member_progress` rows with `leftAt <= now - 7 * DAY` together with their `activity_days` and `completed_tasks` rows in one `prisma.$transaction`.
- The weekly dormancy job (item 6) and the monthly evaluation (item 5) already filter `leftAt: null`, so members who have left are ignored by both.
- Test file `leaving.test.ts`: 6 days inside the window, 8 days outside.

**Acceptance criteria:**

- Rejoining after 6 days restores level, activity days and tasks. Rejoining after 8 days gives a new joiner at level 0.
- Deleting a member's progress also deletes their activity days and tasks in the same operation.
- Level 3 and level 2 members are covered, not only levels 0 and 1.
- Rejoining within seven days while dormant keeps the dormant flag; the next message is deleted and a reactivation thread is opened.

**Out of scope:** changing what counts as activity.

## 9. Launch migration

**Why:** Existing members must not be forced back through level 0 when the system goes live.

**Scope:**

- New script `src/scripts/migrate-onboarding.ts` (same pattern as `src/scripts/deploy-commands.ts`), run as `pnpm tsx src/scripts/migrate-onboarding.ts --dry-run` (report only) or without the flag (apply). It logs in with a one-off `Client` using the `GuildMembers` intent, fetches the guild `config.discord.serverId`, and calls `guild.members.fetch()`.
- Per member: skip bots. Holders of `config.roleIds.regular` or `config.onboarding.roleIds.vcRegular` get launch level 2; every other member who joined before the launch cutoff (`LAUNCH_DATE` constant at the top of the script) gets level 1. Moderators get a level like anyone else.
- Per member it upserts `member_progress` with `level = max(existing level, launch level)` — nobody is downgraded — then calls `applyLevelRoles(member, level)`. No `activity_days` rows are written, so the first monthly evaluation cannot promote anyone by itself.
- Dry run prints the counts per level (1 and 2) and writes nothing.
- Launch checklist, in order: moderators set per-level channel permissions in Discord; all `ONBOARDING_*` env values are set; `ONBOARDING_ENABLED=true`; rules message with the agree button posted and pinned in the rules channel; migration dry run, then apply; `/onboarding` tested in #bot-commands.

**Acceptance criteria:**

- Running the migration twice gives the same result.
- A dry run changes nothing and prints the counts.
- Members who already have a level are not downgraded.
- Existing members' activity history starts empty: the first monthly evaluation cannot promote them by itself, so nobody jumps a level they have not earned (the spec requires at least 3 months for level 2).

**Out of scope:** channel permissions in Discord (moderators do this).

---

## Suggested order of delivery

1. Item 1, then items 2 and 3 in parallel.
2. Items 4, 5 and 8 in parallel (item 8 needs 1, 2 and 4).
3. Item 6 once item 4 is merged, then item 7.
4. Item 9 and the launch checklist.

## Risks

- **GuildMembers intent.** It is a privileged intent: it must be enabled for the bot in the Discord developer portal before items 1, 6, 8 and 9 can run.
- **Moderator configuration.** The bot only assigns roles. Moderators must set per-level permissions in Discord before launch, or the roles do nothing.
- **Timeouts and role order.** Discord only lets the bot time out members whose highest role is below the bot's. Check this before launch.
- **Thread and message permissions.** Item 6 needs `CreatePrivateThreads` and `Manage Messages` in the channels where dormant members write, plus a channel where the private thread is visible to the member. Check the bot's permissions before launch.
