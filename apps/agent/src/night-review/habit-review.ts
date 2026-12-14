import { Array as Arr, Data, DateTime, Effect, Option, Schema } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { closingObjectOf } from "../model-gateway/closing-object.ts";
import { estimatedTokensOf } from "../model-gateway/estimated-tokens.ts";
import { ProactiveMessages } from "../proactive/proactive-messages.ts";
import { localTimeOf } from "../time/local-time.ts";
import { countedFollowUps } from "./counted-follow-ups.ts";
import type { CountedFollowUp } from "./counted-follow-ups.ts";
import type {
  FollowUpGroup,
  FollowUpHabit,
  FollowUpHabitKind,
} from "./follow-up-habit-values.ts";
import { groupWords } from "./follow-up-habit-words.ts";
import { FollowUpHabits } from "./follow-up-habits.ts";
import { followUpPatternsOf, localGroupsOf } from "./follow-up-patterns.ts";
import type { FollowUpPattern } from "./follow-up-patterns.ts";
import { decodeHabitReviewAnswer } from "./habit-review-answer.ts";
import { habitReviewInstructions } from "./habit-review-instructions.ts";
import { HabitReviewRequestSchema } from "./habit-review-request.ts";
import type { ReviewedFollowUp } from "./habit-review-request.ts";
import { NightReviewStore } from "./night-review-store.ts";
import { outcomeCursorOf } from "./outcome-cursor.ts";
import type { OutcomeCursor } from "./outcome-cursor.ts";
import type { NightReviewRun, ReviewRange } from "./review-step.ts";
import { nextOwnerMessagesOf, sentTextOf } from "./sent-message-texts.ts";

const nextOwnerMessagesOfEach = 1;

const encodeRequest = Schema.encodeSync(
  Schema.fromJsonString(HabitReviewRequestSchema)
);

class HabitRefused extends Data.TaggedError("HabitRefused")<
  Record<never, never>
> {}

type LearnedHabit = Pick<FollowUpHabit, "habit" | "group">;

const isSupported = (
  patterns: readonly FollowUpPattern[],
  { habit, group }: LearnedHabit
) =>
  patterns.some(
    (pattern) =>
      pattern.group === group && pattern.supportedHabits.includes(habit)
  );

const undoneHabits = Effect.gen(function* undoneHabitsEffect() {
  const store = yield* NightReviewStore;
  return (yield* store.undoneChanges("habit")).flatMap(({ undo }) =>
    undo.inverse._tag === "RemoveFollowUpHabit" ? [undo.inverse] : []
  );
});

const openPatternsOf = Effect.fnUntraced(function* openPatternsOf(
  followUps: readonly CountedFollowUp[]
) {
  const active = yield* (yield* FollowUpHabits).active;
  const undone = yield* undoneHabits;
  return followUpPatternsOf(followUps).filter(
    (pattern) =>
      active.every(({ group }) => group !== pattern.group) &&
      !undone.some((habit) => isSupported([pattern], habit))
  );
});

const removeHabitsWithoutPattern = Effect.fnUntraced(
  function* removeHabitsWithoutPattern(followUps: readonly CountedFollowUp[]) {
    const habits = yield* FollowUpHabits;
    const patterns = followUpPatternsOf(followUps);
    const active = yield* habits.active;
    yield* habits.keepOnly(
      active.filter((habit) => isSupported(patterns, habit))
    );
  }
);

const isAfter = (
  { windowEndsAt, eventId }: CountedFollowUp,
  cursor: OutcomeCursor
) =>
  windowEndsAt === cursor.windowEndsAt
    ? eventId > cursor.eventId
    : windowEndsAt > cursor.windowEndsAt;

const reviewedFollowUpOf = Effect.fnUntraced(function* reviewedFollowUpOf(
  followUp: CountedFollowUp
) {
  const { eventId, sentAt, timeZone, useful } = followUp;
  return {
    sentAt: localTimeOf(sentAt, timeZone),
    ...localGroupsOf(followUp),
    label: useful ? "useful" : "not_useful",
    ...(yield* sentTextOf(eventId)),
    nextOwnerMessages: yield* nextOwnerMessagesOf({
      sentAt: DateTime.formatIso(sentAt),
      timeZone,
      limit: nextOwnerMessagesOfEach,
    }),
  } satisfies ReviewedFollowUp;
});

const newestWithinLimit = Effect.fnUntraced(function* newestWithinLimit(
  followUps: readonly CountedFollowUp[],
  { compactionHistoryTokenLimit }: BehaviorConfig
) {
  const reviewed: ReviewedFollowUp[] = [];
  let tokens = 0;
  for (const followUp of followUps) {
    const next = yield* reviewedFollowUpOf(followUp);
    tokens += estimatedTokensOf(JSON.stringify(next));
    if (tokens > compactionHistoryTokenLimit) {
      break;
    }
    reviewed.push(next);
  }
  return reviewed;
});

const patternId = (index: number) => `t${index + 1}`;

const reviewedPatternOf = (
  { group, numbers, supportedHabits }: FollowUpPattern,
  index: number
) => ({
  id: patternId(index),
  group,
  when: groupWords[group],
  ...numbers,
  allowedHabits: supportedHabits,
});

interface AskedHabits {
  readonly run: NightReviewRun;
  readonly timeZone: DateTime.TimeZone;
  readonly groups: readonly FollowUpGroup[];
}

const learnHabit = Effect.fnUntraced(function* learnHabit(
  { run, timeZone }: AskedHabits,
  learned: {
    readonly habit: FollowUpHabitKind;
    readonly group: FollowUpGroup;
  }
) {
  const habits = yield* FollowUpHabits;
  const store = yield* NightReviewStore;
  const followUps = yield* countedFollowUps(yield* ProactiveMessages, timeZone);
  if (!isSupported(yield* openPatternsOf(followUps), learned)) {
    return yield* new HabitRefused();
  }
  const made = yield* habits.learn(learned);
  yield* store.recordChange({
    runEventId: run.event.eventId,
    kind: "habit",
    noteIds: [],
    inverse: { _tag: "RemoveFollowUpHabit", ...made },
  });
});

const applyHabitAnswer = Effect.fnUntraced(function* applyHabitAnswer(
  asked: AskedHabits,
  text: string
) {
  const answer = yield* decodeHabitReviewAnswer(closingObjectOf(text));
  if (answer.habit === "no_change") {
    return { changes: {}, dropped: 0 };
  }
  const group = asked.groups.find(
    (_, index) => patternId(index) === answer.pattern
  );
  if (group === undefined) {
    return yield* new HabitRefused();
  }
  yield* learnHabit(asked, { habit: answer.habit, group });
  return { changes: { habit: 1 }, dropped: 0 };
});

const nextHabitBatch = Effect.fnUntraced(function* nextHabitBatch(
  run: NightReviewRun,
  { cursor }: ReviewRange
) {
  const timeZone = run.schedule.repeat?.timeZone ?? DateTime.zoneMakeOffset(0);
  const followUps = yield* countedFollowUps(yield* ProactiveMessages, timeZone);
  yield* removeHabitsWithoutPattern(followUps);
  const patterns = yield* openPatternsOf(followUps);
  const [newest] = followUps;
  if (
    newest === undefined ||
    patterns.length === 0 ||
    !isAfter(newest, outcomeCursorOf(cursor))
  ) {
    return Option.none();
  }
  const reviewed = yield* newestWithinLimit(followUps, run.behavior);
  const asked = { run, timeZone, groups: patterns.map(({ group }) => group) };
  return Option.some({
    end: { windowEndsAt: newest.windowEndsAt, eventId: newest.eventId },
    inputs: reviewed.length,
    system: habitReviewInstructions,
    requests: Arr.of(
      encodeRequest({
        patterns: patterns.map(reviewedPatternOf),
        followUps: reviewed,
      })
    ),
    apply: ([answer]: Arr.NonEmptyReadonlyArray<string>) =>
      applyHabitAnswer(asked, answer),
  });
});

export const habitReview = {
  name: "habits",
  task: "outcome_review",
  nextBatch: nextHabitBatch,
} as const;
