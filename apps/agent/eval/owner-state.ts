import { and, eq } from "drizzle-orm";
import { DateTime, Effect, Option, Schema } from "effect";

import { isChoiceProposal } from "../src/approval/pending-approval.ts";
import type { ChoiceProposal } from "../src/approval/pending-approval.ts";
import { PendingApprovals } from "../src/approval/pending-approvals.ts";
import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { Journal } from "../src/journal/journal.ts";
import type { JournalEntry } from "../src/journal/journal.ts";
import { UsageLedger } from "../src/model-gateway/usage-ledger.ts";
import type { UsageRecord } from "../src/model-gateway/usage-ledger.ts";
import { FollowUpHabits } from "../src/night-review/follow-up-habits.ts";
import { ProfileQuestions } from "../src/night-review/profile-questions.ts";
import type { NoteSource } from "../src/notes/note.ts";
import type { ListedNote } from "../src/notes/notes.ts";
import { Notes } from "../src/notes/notes.ts";
import {
  pendingTopicsOf,
  readOnboardingFacts,
} from "../src/onboarding/onboarding-state.ts";
import { onboardingTopics } from "../src/onboarding/onboarding-topics.ts";
import { AgentStorage } from "../src/personal-agent/agent-storage.ts";
import { Inbox } from "../src/personal-agent/inbox.ts";
import {
  notes as storedNotes,
  profileEntries,
} from "../src/personal-agent/storage-schema.ts";
import { OwnerPreferences } from "../src/preferences/owner-preferences.ts";
import { profileLimitsOf } from "../src/profile/profile-limits.ts";
import { Profile } from "../src/profile/profile.ts";
import { textOfAction } from "../src/schedule/schedule-action.ts";
import type { Schedule } from "../src/schedule/schedule.ts";
import { Schedules } from "../src/schedule/schedules.ts";
import { instantOfLocalDueTime } from "../src/time/local-due-time.ts";
import { nextOccurrence } from "../src/time/next-occurrence.ts";
import { TurnTraces } from "../src/tracing/turn-trace.ts";
import type {
  JobTurnTrace,
  ModelTurnTrace,
  StoredTurnTrace,
} from "../src/tracing/turn-trace.ts";
import type {
  AgentState,
  ObservedMcpCall,
  ObservedNightReviewStep,
  ObservedNote,
  ObservedOwnerSetup,
  ObservedProposal,
  ObservedSchedule,
  ObservedScriptRead,
  ObservedToolCall,
  ObservedUsage,
  SeedNote,
  SeedProfileEntry,
  SeedRequest,
  SeedResponse,
  SeedSchedule,
} from "./eval-contract.ts";
import { observeGoals, seedGoals } from "./goal-state.ts";
import { observeBackgroundJobs } from "./job-state.ts";
import {
  localClockTimeOf,
  localDaysBetween,
  localDueTimeAfterDays,
  ownerZone,
} from "./owner-clock.ts";
import { observePages } from "./page-state.ts";
import { moveQuietHoursAwayFromNow } from "./quiet-hours-away.ts";
import { seedChat } from "./seed-chat.ts";
import { seedPages } from "./seed-pages.ts";
import {
  observeOutcomeLabels,
  seedLabelledFollowUps,
  seedProactiveMessages,
} from "./seed-proactive-messages.ts";
import { seedFiles, seedTrackers } from "./seed-records.ts";
import { observeWatches } from "./watch-state.ts";

export const seedEventId = "eval-seed";

const seedNoteSource = (
  conversationId: string,
  note: SeedNote,
  position: number
): NoteSource => ({
  eventId: `${seedEventId}-${position}`,
  channel: "telegram",
  conversationId,
  channelMessageId: `${seedEventId}-${position}`,
  ...(note.forwardedFrom === undefined
    ? { trustLevel: "owner" }
    : {
        trustLevel: "untrusted",
        forwardOrigin: note.forwardedFrom,
        forwardedText: note.text,
      }),
});

const seedOpenLoop = (
  { openLoop }: SeedNote,
  now: DateTime.Utc,
  timeZone: DateTime.TimeZone
) =>
  openLoop === undefined
    ? undefined
    : {
        kind: openLoop.kind,
        ...(openLoop.dueInDays === undefined
          ? {}
          : {
              dueAt: DateTime.toUtc(
                DateTime.add(DateTime.setZone(now, timeZone), {
                  days: openLoop.dueInDays,
                })
              ),
            }),
      };

const seedScheduleDue = Effect.fnUntraced(function* seedScheduleDue(
  schedule: SeedSchedule
) {
  const now = yield* DateTime.now;
  const timeZone = yield* ownerZone;
  if ("repeat" in schedule) {
    return {
      dueAt: nextOccurrence(schedule.repeat, now, timeZone),
      repeat: { rule: schedule.repeat, timeZone },
    };
  }
  const localDueTime = localDueTimeAfterDays(now, timeZone, {
    days: schedule.dueInDays,
    time: schedule.time,
  });
  return {
    dueAt: Option.getOrThrow(instantOfLocalDueTime(localDueTime, timeZone)),
  };
});

const seedSchedule = Effect.fnUntraced(function* seedSchedule(
  schedule: SeedSchedule,
  position: number
) {
  const schedules = yield* Schedules;
  yield* schedules.set({
    action: schedule.action,
    setBy: "owner",
    sourceEventId: `${seedEventId}-schedule-${position}`,
    ...(yield* seedScheduleDue(schedule)),
  });
});

const keptTime = (now: DateTime.Utc, keptDaysAgo: number) =>
  DateTime.formatIso(DateTime.subtract(now, { days: keptDaysAgo }));

const moveKeptTime = Effect.fnUntraced(function* moveKeptTime(
  { keptDaysAgo }: SeedNote,
  noteId: string,
  now: DateTime.Utc
) {
  if (keptDaysAgo === undefined) {
    return;
  }
  const { database } = yield* AgentStorage;
  const keptAt = keptTime(now, keptDaysAgo);
  yield* database
    .update(storedNotes)
    .set({ capturedAt: keptAt, lastCheckedAt: keptAt })
    .where(eq(storedNotes.noteId, noteId));
});

const seedProfileEntry = Effect.fnUntraced(function* seedProfileEntry(
  { kind, source, text, keptDaysAgo }: SeedProfileEntry,
  now: DateTime.Utc
) {
  const profile = yield* Profile;
  yield* profile.add({
    kind,
    source: source ?? "owner",
    text,
    eventId: seedEventId,
    limits: profileLimitsOf(defaultBehaviorConfig),
  });
  if (keptDaysAgo === undefined) {
    return;
  }
  const { database } = yield* AgentStorage;
  yield* database
    .update(profileEntries)
    .set({ addedAt: keptTime(now, keptDaysAgo) })
    .where(and(eq(profileEntries.kind, kind), eq(profileEntries.text, text)));
});

const endOnboarding = Effect.gen(function* endOnboardingEffect() {
  const journal = yield* Journal;
  yield* Effect.forEach(
    onboardingTopics,
    (topic) =>
      journal.append({
        _tag: "OnboardingTopicEnded",
        eventId: seedEventId,
        topic,
        outcome: "answered",
      }),
    { discard: true }
  );
});

export const seedOwnerState = Effect.fnUntraced(function* seedOwnerState(
  request: SeedRequest
) {
  const notes = yield* Notes;
  const preferences = yield* OwnerPreferences;
  if (request.timeZone !== undefined) {
    yield* preferences.setTimeZone(request.timeZone, seedEventId);
  }
  if (request.identityPreset !== undefined) {
    yield* preferences.setIdentityPreset(request.identityPreset, seedEventId);
  }
  if (request.detailLevel !== undefined) {
    yield* preferences.setDetailLevel(request.detailLevel, seedEventId);
  }
  if (request.quietHoursAwayFromNow === true) {
    yield* moveQuietHoursAwayFromNow(seedEventId);
  }
  if (request.onboardingDone === true) {
    yield* endOnboarding;
  }
  const now = yield* DateTime.now;
  const timeZone = yield* ownerZone;
  yield* Effect.forEach(
    request.notes,
    (note, position) =>
      notes
        .capture({
          text: note.text,
          url: note.url,
          openLoop: seedOpenLoop(note, now, timeZone),
          source: seedNoteSource(request.conversationId, note, position + 1),
        })
        .pipe(
          Effect.flatMap((kept) => moveKeptTime(note, kept.note.noteId, now))
        ),
    { discard: true }
  );
  yield* Effect.forEach(request.schedules, seedSchedule, { discard: true });
  yield* Effect.forEach(
    request.profile,
    (entry) => seedProfileEntry(entry, now),
    { discard: true }
  );
  const seededTrackerEntryCount = yield* seedTrackers(request.trackers);
  yield* seedFiles(request.files);
  yield* seedProactiveMessages(request.proactiveMessages ?? []);
  yield* seedLabelledFollowUps(request.labelledFollowUps ?? []);
  const followUpHabits = yield* FollowUpHabits;
  yield* Effect.forEach(request.followUpHabits ?? [], followUpHabits.learn, {
    discard: true,
  });
  yield* seedGoals(request.goals ?? [], seedEventId);
  yield* seedPages(request.pages ?? []);
  if (request.chat !== undefined) {
    yield* seedChat(request.chat, seedEventId);
  }
  return {
    seededNoteCount: request.notes.length,
    seededProfileEntryCount: request.profile.length,
    seededScheduleCount: request.schedules.length,
    seededTrackerEntryCount,
    seededFileCount: request.files.length,
  } satisfies SeedResponse;
});

const observedOpenLoop = (
  { openLoop }: ListedNote,
  now: DateTime.Utc,
  timeZone: DateTime.TimeZone
) =>
  openLoop === undefined
    ? {}
    : {
        openLoop: {
          state:
            openLoop._tag === "Open" ? ("open" as const) : ("closed" as const),
          ...(openLoop._tag === "Closed" ? { reason: openLoop.reason } : {}),
          ...(openLoop.dueAt === undefined
            ? {}
            : {
                dueInDays: localDaysBetween(now, openLoop.dueAt, timeZone),
              }),
        },
      };

const observedNote = (
  note: ListedNote,
  now: DateTime.Utc,
  timeZone: DateTime.TimeZone
): ObservedNote => ({
  ...observedOpenLoop(note, now, timeZone),
  noteId: note.noteId,
  text: note.text,
  trustLevel: note.trustLevel,
  linkedNoteIds: note.linkedNoteIds,
  ...(note.url === undefined ? {} : { url: note.url }),
  ...(note.source.forwardOrigin === undefined
    ? {}
    : { forwardOrigin: note.source.forwardOrigin }),
});

const observedSchedule = (
  { scheduleId, action, repeat, nextDueAt, setBy, openLoopIds }: Schedule,
  now: DateTime.Utc,
  timeZone: DateTime.TimeZone
): ObservedSchedule => ({
  scheduleId,
  action: action._tag,
  text: textOfAction(action),
  isFollowUp: setBy === "agent" && openLoopIds.length > 0,
  ...(repeat === undefined ? {} : { repeat: repeat.rule }),
  localTime: localClockTimeOf(nextDueAt, timeZone),
  dueInDays: localDaysBetween(now, nextDueAt, timeZone),
});

const DueInputSchema = Schema.Struct({
  localDueTime: Schema.optionalKey(Schema.String),
  openLoop: Schema.optionalKey(
    Schema.Struct({ localDueTime: Schema.optionalKey(Schema.String) })
  ),
});

const decodeDueInput = Schema.decodeUnknownOption(DueInputSchema);

const offeredDueInDays = (
  input: unknown,
  now: DateTime.Utc,
  timeZone: DateTime.TimeZone
) =>
  decodeDueInput(input).pipe(
    Option.flatMap(({ localDueTime, openLoop }) =>
      Option.fromNullishOr(localDueTime ?? openLoop?.localDueTime)
    ),
    Option.flatMap((local) => instantOfLocalDueTime(local, timeZone)),
    Option.match({
      onNone: () => ({}),
      onSome: (dueAt) => ({
        dueInDays: localDaysBetween(now, dueAt, timeZone),
      }),
    })
  );

const observedProposal = (
  { state, proposal }: ChoiceProposal,
  {
    fromWatch,
    now,
    timeZone,
  }: {
    readonly fromWatch: boolean;
    readonly now: DateTime.Utc;
    readonly timeZone: DateTime.TimeZone;
  }
): ObservedProposal => ({
  state,
  fromWatch,
  choices: proposal.choices.map(({ name, actions }) => ({
    name,
    actions: actions.map(({ toolName, frozenInput }) => ({
      tool: toolName,
      input: JSON.stringify(frozenInput),
      ...offeredDueInDays(frozenInput, now, timeZone),
    })),
  })),
});

type StoredModelTurnTrace = StoredTurnTrace<ModelTurnTrace>;

type StoredToolTurnTrace = StoredTurnTrace<ModelTurnTrace | JobTurnTrace>;

const modelTurnTracesOf = (
  traces: readonly StoredTurnTrace[]
): StoredModelTurnTrace[] =>
  traces.flatMap(({ trace, ...rest }) =>
    trace.task === "reply" ||
    trace.task === "scheduled_task" ||
    trace.task === "proactive" ||
    trace.task === "trigger"
      ? [{ ...rest, trace }]
      : []
  );

const toolTurnTracesOf = (
  traces: readonly StoredTurnTrace[]
): StoredToolTurnTrace[] =>
  traces.flatMap(({ trace, ...rest }) =>
    trace.task === "reply" ||
    trace.task === "scheduled_task" ||
    trace.task === "proactive" ||
    trace.task === "trigger" ||
    trace.task === "job_turn"
      ? [{ ...rest, trace }]
      : []
  );

const observedToolCalls = (
  traces: readonly StoredToolTurnTrace[]
): ObservedToolCall[] =>
  traces.flatMap(({ trace }) =>
    trace.steps.flatMap((step) =>
      step.toolCalls.map((call) => ({
        eventId: trace.eventId,
        name: call.name,
        input: call.input,
        output: call.output,
        failed: call.failed,
      }))
    )
  );

const observedScriptReads = (
  traces: readonly StoredToolTurnTrace[]
): ObservedScriptRead[] =>
  traces.flatMap(({ trace }) =>
    trace.steps.flatMap((step) =>
      step.toolCalls.flatMap((call) =>
        (call.scriptRun?.reads ?? []).map(({ tool, destination, status }) => ({
          tool,
          destination,
          status,
        }))
      )
    )
  );

const observedNightReviewSteps = (
  traces: readonly StoredTurnTrace[]
): readonly ObservedNightReviewStep[] =>
  traces.flatMap(({ trace }) =>
    trace.task === "night_review" ? trace.reviewSteps : []
  );

const observedUsage = (record: UsageRecord): ObservedUsage => ({
  task: record.task,
  inputTokens: record.inputTokens,
  outputTokens: record.outputTokens,
  cachedInputTokens: record.cachedInputTokens,
  costUsd: record.costUsd,
});

const observedMcpCalls = (
  entries: readonly JournalEntry[]
): readonly ObservedMcpCall[] =>
  entries.flatMap(({ record }) =>
    record._tag === "McpToolCalled"
      ? [
          {
            catalogId: record.catalogId,
            tool: record.tool,
            status: record.status,
          },
        ]
      : []
  );

const observeOwnerSetup = Effect.gen(function* observeOwnerSetupEffect() {
  const preferences = yield* OwnerPreferences;
  const facts = yield* readOnboardingFacts({
    journal: yield* Journal,
    preferences,
    schedules: yield* Schedules,
    defaultQuietHours: defaultBehaviorConfig.quietHours,
  });
  const { preset, source } = yield* preferences.identityPreset;
  return {
    timeZone: Option.getOrNull(yield* preferences.timeZone),
    identityPreset: source === "default" ? null : preset,
    openOnboardingTopics: pendingTopicsOf(facts),
  } satisfies ObservedOwnerSetup;
});

export const observeOwnerState = Effect.gen(function* observeOwnerState() {
  const inbox = yield* Inbox;
  const notes = yield* Notes;
  const profile = yield* Profile;
  const questionedFact = yield* (yield* ProfileQuestions).openFact;
  const traces = yield* TurnTraces;
  const usage = yield* UsageLedger;
  const schedules = yield* Schedules;
  const pendingApprovals = yield* PendingApprovals;
  const now = yield* DateTime.now;
  const timeZone = yield* ownerZone;
  const pendingEventCount = (yield* inbox.pending).length;
  const storedTraces = yield* traces.read;
  const toolTurns = toolTurnTracesOf(storedTraces);
  const turns = modelTurnTracesOf(storedTraces);
  const watchEventIds = new Set(
    turns.flatMap(({ trace }) =>
      trace.task === "trigger" ? [trace.eventId] : []
    )
  );
  const approvals = yield* Effect.forEach(
    [...new Set(turns.map(({ trace }) => trace.eventId))],
    (eventId) =>
      pendingApprovals.forTurn(eventId).pipe(
        Effect.map((made) =>
          made.filter(isChoiceProposal).map((approval) =>
            observedProposal(approval, {
              fromWatch: watchEventIds.has(eventId),
              now,
              timeZone,
            })
          )
        )
      )
  );
  return {
    ownerSetup: yield* observeOwnerSetup,
    pendingEventCount,
    notes: (yield* notes.list).map((note) => observedNote(note, now, timeZone)),
    profile: (yield* profile.read).map(({ kind, source, text }) => ({
      kind,
      source,
      text,
    })),
    ...(Option.isSome(questionedFact)
      ? { openProfileQuestionFact: questionedFact.value.text }
      : {}),
    toolCalls: observedToolCalls(toolTurns),
    mcpCalls: observedMcpCalls(yield* (yield* Journal).read),
    scriptReads: observedScriptReads(toolTurns),
    usage: (yield* usage.read).map(observedUsage),
    schedules: (yield* schedules.listActive).map((schedule) =>
      observedSchedule(schedule, now, timeZone)
    ),
    proposals: approvals.flat(),
    ...(yield* observeBackgroundJobs),
    ...(yield* observeWatches(storedTraces)),
    outcomeLabels: yield* observeOutcomeLabels,
    followUpHabits: (yield* (yield* FollowUpHabits).active).map(
      ({ habit, group }) => ({ habit, group })
    ),
    nightReviewSteps: observedNightReviewSteps(storedTraces),
    ...(yield* observeGoals),
    pages: yield* observePages,
  } satisfies AgentState;
});
