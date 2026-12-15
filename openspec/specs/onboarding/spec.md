# onboarding Specification

## Purpose

Records member activity as one activity day per member per UTC day, so that later onboarding items (monthly evaluation for levels 2/3, dormancy) can compute how many days a member was active in a given calendar month. Also provides pure helpers for evaluating monthly activity requirements.

## Requirements

### Requirement: Record one activity day per member per UTC day

The system SHALL record at most one activity row per member per UTC calendar day. Multiple qualifying events on the same day SHALL produce exactly one row.

#### Scenario: Ten messages on one day produce one activity day

- **WHEN** a member sends ten messages on the same UTC day
- **THEN** exactly one activity row exists for that member and date

#### Scenario: Activity across midnight UTC is split into two days

- **WHEN** a member sends a message at 23:59 UTC and another at 00:01 UTC the next day
- **THEN** two activity rows exist, one for each UTC date

### Requirement: Days and months are always UTC

All date computations (day keys, month boundaries, year boundaries) SHALL use UTC. Local timezones SHALL NOT affect activity recording or evaluation.

#### Scenario: Month boundary in UTC

- **WHEN** a member is active on the last day of a UTC month and the first day of the next UTC month
- **THEN** the two days fall into different UTC months for monthly evaluation

#### Scenario: Year boundary in UTC

- **WHEN** the current month is January
- **THEN** the "last 3 calendar months" window SHALL be October, November, and December of the previous year

### Requirement: Count qualifying events as activity

The system SHALL count the following as activity: sending a message, creating a new thread or forum post, and joining a voice channel. The system SHALL NOT count leaving a voice channel or moving between voice channels as activity.

#### Scenario: Joining a voice channel counts

- **WHEN** a member joins a voice channel (previous channel is null, new channel is not null)
- **THEN** an activity day is recorded for that UTC date

#### Scenario: Leaving or moving inside voice does not count

- **WHEN** a member leaves a voice channel or moves from one voice channel to another
- **THEN** no additional activity day is recorded

### Requirement: Monthly activity evaluation checks each of the last 3 calendar months

The helper `meetsMonthlyActivity` SHALL return true only when each of the 3 calendar months immediately before the current month of the given time contains at least the minimum number of active days. The current month SHALL never be counted.

#### Scenario: 36 days packed into two months is rejected

- **WHEN** a member has 18 active days in each of two of the last 3 months and 0 in the third
- **THEN** `meetsMonthlyActivity` returns false

#### Scenario: 12 days in each of the last 3 months is accepted

- **WHEN** a member has at least 12 active days in each of the 3 calendar months before the current month
- **THEN** `meetsMonthlyActivity` with minDays=12 returns true

#### Scenario: Current month is never counted

- **WHEN** a member has many active days in the current month but fewer than the minimum in one of the last 3 months
- **THEN** `meetsMonthlyActivity` returns false

### Requirement: Bots and dormant members are never counted as active

The system SHALL NOT record activity for bot users. The system SHALL NOT record activity for members marked as dormant.

#### Scenario: Bot message produces no activity row

- **WHEN** a bot user sends a message
- **THEN** no activity row is created

#### Scenario: Dormant member message produces no activity row

- **WHEN** a dormant member sends a message
- **THEN** no activity row is created
