# Onboarding item 3 — Rules agreement

OpenSpec change for [#160](https://github.com/r-webdev/webdev-bot/issues/160), part of epic #157. Depends on the [level foundation](onboarding.item-1.md) from #158.

The [business spec](https://github.com/r-webdev/webdev-bot/blob/chore/spec-onboarding/docs/spec/onboarding.md) and [implementation plan](https://github.com/r-webdev/webdev-bot/blob/chore/spec-onboarding/docs/spec/onboarding.plan.md) live on `chore/spec-onboarding`. This draft adds requirements to the [onboarding capability](../../openspec/specs/onboarding/spec.md).

## Purpose

Agreeing to the rules is the only step needed to reach level 1. Discord grants access to general chat, voice and attachments through the configured roles. The bot manages role membership. Server administrators configure channel permissions.

## ADDED Requirements

### Requirement: Persistent rules button

The bot SHALL provide a reusable message containing the server rules and one **Agree** button with the stable custom ID `onboarding:agree`. With onboarding enabled, the bot SHALL handle existing buttons after startup.

#### Scenario: A member uses a pre-restart message

- **GIVEN** the rules message was posted before the bot restarted
- **WHEN** a member presses Agree after the restart
- **THEN** the bot evaluates the member's current stored level without reposting the message
- **AND** the button remains available to other members

#### Scenario: Onboarding is disabled

- **WHEN** onboarding is disabled
- **THEN** startup requires neither onboarding channel ID
- **AND** an existing button cannot change progress, grant roles or send a welcome

### Requirement: Record agreement and welcome the member

The bot SHALL promote a non-bot member at level 0 to level 1 on agreement. The persisted level SHALL serve as the agreement record for item 4.

#### Scenario: Existing member without progress

- **GIVEN** an eligible guild member has no progress row
- **WHEN** they press Agree
- **THEN** the bot SHALL automatically create their progress at level 0 and process agreement in the same interaction
- **AND** concurrent initialization SHALL preserve any existing progress

#### Scenario: First agreement

- **GIVEN** a member has a level 0 progress row
- **WHEN** they press Agree in the rules channel
- **THEN** their stored level becomes 1 and they hold level roles 0 and 1
- **AND** the bot sends one ephemeral welcome visible only to the member, directing them to run `/onboarding` in the configured #bot-commands channel
- **AND** unrelated roles and progress fields remain unchanged

#### Scenario: A member has already agreed

- **GIVEN** the stored level is 1, 2 or 3
- **WHEN** the member presses Agree
- **THEN** only that member receives a short reply such as “You’ve already agreed to the rules.”
- **AND** the bot restores any missing roles from level 0 through the stored level, preserves existing roles and progress, and posts no welcome

#### Scenario: Two clicks overlap

- **WHEN** two interactions attempt the same level 0 promotion concurrently
- **THEN** only one transition succeeds and only its handler sends a private welcome
- **AND** the other interaction receives a private reply

## Implementation changes

| Location                                   | Work                                                                                                                                                                                                                           |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `src/env.ts`                               | Add `config.onboarding.channelIds.rules` and `.botCommands` using `ONBOARDING_RULES_CHANNEL_ID` and `ONBOARDING_BOT_COMMANDS_CHANNEL_ID`. Follow the existing conditional role ID validation.                                  |
| `src/features/onboarding/config.ts`        | Export the approved server rules text.                                                                                                                                                                                         |
| `src/features/onboarding/agree.ts`         | Import the rules from `./config.js` and build the reusable message with `customId('onboarding', 'agree')`. Resolve the clicking guild member, check the feature flag, channel and bot exemption, and read progress by user ID. |
| `src/features/interaction-create/index.ts` | Ensure startup loads the handler. Register one `onboarding` handler through `registerButtonSubmitInteraction` and dispatch on the parsed action. The registry stores one handler per prefix, so future actions must share it.  |
| `src/features/onboarding/agree.test.ts`    | Cover the message, eligibility, replies, persistence, role calls and failure paths using the Node test runner and mocked dependencies.                                                                                         |

Reuse `nextLevel(current, LevelEvent.Agree)` for eligibility and the target level. If exposing the planned `canAgree` helper, delegate to that transition. Reuse `applyLevelRoles` for cumulative roles. Item 4 can check `level >= Level.AgreedToRules`. No schema migration, agreement timestamp, new dependency or in-memory collector is needed.

### Consistency and recovery

Apply roles before persisting the promotion, following item 1's role-first join flow. The original item 3 plan writes progress first. A role failure with that ordering would leave the member at level 1 and block retry through Agree.

1. Acknowledge privately before slow operations. After eligibility checks, create missing progress at level 0 by user ID without overwriting an existing row. If the stored level is invalid, log the problem and reply privately without changing roles.
2. For eligible members, apply level 1 roles. On failure, keep progress at 0 so another click can retry.
3. Conditionally update `member_progress` by user ID and level 0. Only the handler that updates one row sends the private welcome. Concurrent clicks may repeat idempotent role operations.
4. If the write fails or loses a race, reload progress and reconcile roles to the stored level. Log any unresolved mismatch for moderator repair. Discord and SQLite cannot commit atomically.
5. If the welcome fails after promotion, retain the agreement, log the failure and keep all replies private. Avoid a second promotion or an automatic duplicate welcome.

## Delivery boundaries

- Item 4 owns the task list and `/onboarding`. Coordinate launch so the command exists when members see the welcome.
- Item 7 owns reactivation threads. Keep the message builder reusable and restrict this initial entry point to the configured rules channel.
- Item 9 owns posting and pinning the rules message. Do not publish a new message on each startup. Verify the bot can send messages and manage level roles, and that level 0 members can see the rules.

## Verification

- Exercise levels 0–3, bots, disabled onboarding, wrong channel, unknown actions, missing progress, overlapping clicks and each failure above. Verify that only the winning transition sends a private welcome and no click posts publicly.
- Check enabled and disabled channel configuration. Run `pnpm lint`, `pnpm fmt:check`, `pnpm typecheck`, `pnpm test`, `pnpm build` and `pnpm test:ci` for the implementation.
- In a test guild, post the message once, restart the bot and click with a level 0 account. Check stored progress, role membership, actual channel access and the private welcome with its channel mention. Click again and verify the second reply is private.

## Pull request note

Include this behavior in the PR description for #160.

> Members who joined before progress tracking began can press Agree without moderator intervention. The bot automatically creates a missing progress row at level 0 and processes the same click. Existing progress is preserved.
