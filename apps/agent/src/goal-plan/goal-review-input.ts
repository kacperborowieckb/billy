import { DateTime, Effect, Option } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { estimatedTokensOf } from "../model-gateway/estimated-tokens.ts";
import type { MessageInReview } from "../night-review/memory-change-check.ts";
import type { ReviewedMessage } from "../night-review/memory-review-request.ts";
import type { ReviewRange } from "../night-review/review-step.ts";
import {
  inReview,
  newOwnerMessages,
  ownerReplyBefore,
} from "../night-review/reviewed-messages.ts";
import type { OwnerPreferences } from "../preferences/owner-preferences.ts";
import { Profile } from "../profile/profile.ts";
import type { ProfileEntry } from "../profile/profile.ts";
import { routineProgressOf } from "../routine/routine-progress-now.ts";
import { Routines } from "../routine/routines.ts";
import type { StoredRoutine } from "../routine/routines.ts";
import { sha256Hex } from "../sha256-hex.ts";
import { localTimeOf } from "../time/local-time.ts";
import { ownerTimeZone } from "../time/owner-current-time.ts";
import { Redactor } from "../tracing/redactor.ts";
import type { GoalPlan } from "./goal-plan.ts";
import { GoalPlans } from "./goal-plans.ts";
import { goalReviewCursorOf } from "./goal-review-cursor.ts";
import type { GoalReviewCursor } from "./goal-review-cursor.ts";
import type {
  GoalReviewRequest,
  ReviewedRoutine,
} from "./goal-review-request.ts";

export interface GoalsInReview {
  readonly facts: ReadonlyMap<string, ProfileEntry>;
  readonly messages: ReadonlyMap<string, MessageInReview>;
  readonly plans: ReadonlyMap<string, GoalPlan>;
  readonly routines: ReadonlyMap<string, StoredRoutine>;
}

export interface GoalInput {
  readonly request: GoalReviewRequest;
  readonly goals: GoalsInReview;
  readonly inputs: number;
  readonly start: GoalReviewCursor;
  readonly end: GoalReviewCursor;
}

const withIds = <Item>(
  prefix: string,
  items: readonly Item[]
): ReadonlyMap<string, Item> =>
  new Map(items.map((item, index) => [`${prefix}${index + 1}`, item]));

const idsWhere = <Item>(
  items: ReadonlyMap<string, Item>,
  holds: (item: Item) => boolean
) => [...items].flatMap(([id, item]) => (holds(item) ? [id] : []));

const factsToReview = Effect.fnUntraced(function* factsToReview(
  after: string,
  through: string | undefined,
  limit: number
) {
  const planned = yield* (yield* GoalPlans).plannedProfileEntryIds;
  const waiting = (yield* (yield* Profile).read).filter(
    ({ kind, entryId, addedAt }) =>
      kind === "fact" &&
      addedAt > after &&
      (through === undefined || addedAt <= through) &&
      !planned.has(entryId)
  );
  const lastAddedAt = waiting.slice(0, limit).at(-1)?.addedAt ?? after;
  return waiting.filter(({ addedAt }) => addedAt <= lastAddedAt);
});

interface MessageInput {
  readonly after: number;
  readonly through: number | undefined;
  readonly timeZone: DateTime.TimeZone;
  readonly tokenLimit: number;
}

const messagesToReview = Effect.fnUntraced(function* messagesToReview({
  after,
  through,
  timeZone,
  tokenLimit,
}: MessageInput) {
  const { redact } = yield* Redactor;
  const messages: MessageInReview[] = [];
  const shown: Omit<ReviewedMessage, "id">[] = [];
  const turnsRead = new Set<string>();
  let tokens = 0;
  for (const event of yield* newOwnerMessages({ after, through })) {
    const reviewed = yield* inReview(event);
    const earlierReply = turnsRead.has(reviewed.turnEventId)
      ? Option.none<string>()
      : yield* ownerReplyBefore(reviewed.turnEventId);
    tokens += estimatedTokensOf(
      [event.text, ...Option.toArray(earlierReply)].join("\n")
    );
    if (tokens > tokenLimit && messages.length > 0) {
      break;
    }
    turnsRead.add(reviewed.turnEventId);
    messages.push(reviewed);
    shown.push({
      sentAt: localTimeOf(DateTime.makeUnsafe(event.sentAt), timeZone),
      text: redact(event.text),
      ...(Option.isSome(earlierReply)
        ? { earlierReply: redact(earlierReply.value) }
        : {}),
    });
  }
  return {
    messages: withIds("m", messages),
    shown: shown.map((message, index) => ({ id: `m${index + 1}`, ...message })),
    last: messages.at(-1)?.event.sequence ?? after,
  };
});

const routinesThatCanShowAGoal = Effect.fnUntraced(
  function* routinesThatCanShowAGoal(plans: readonly GoalPlan[]) {
    const { questions } = yield* GoalPlans;
    const linked = yield* Effect.forEach(
      plans.filter(({ state }) => state === "active"),
      ({ goalPlanId, routineIds }) =>
        questions
          .askedEvidenceIds(goalPlanId)
          .pipe(
            Effect.map((asked) =>
              routineIds.filter((routineId) => !asked.includes(routineId))
            )
          )
    );
    return new Set(linked.flat());
  }
);

const reviewedRoutineOf = Effect.fnUntraced(function* reviewedRoutineOf(
  behavior: BehaviorConfig,
  [id, routine]: readonly [string, StoredRoutine],
  withNumbers: boolean
): Effect.fn.Return<
  ReviewedRoutine,
  unknown,
  OwnerPreferences | Redactor | Routines
> {
  const { redact } = yield* Redactor;
  const named = { id, name: redact(routine.name) };
  if (!withNumbers) {
    return named;
  }
  const progress = yield* routineProgressOf(
    {
      routines: yield* Routines,
      ownerTimeZone: Effect.succeed(yield* ownerTimeZone(behavior)),
    },
    routine
  );
  if (progress.streak === undefined) {
    return named;
  }
  const { streak, doneThisWeek, daysThisWeek } = progress;
  return {
    ...named,
    numbers: { streak, doneThisWeek, daysThisWeek },
  };
});

export const goalInputOf = Effect.fnUntraced(function* goalInputOf(
  behavior: BehaviorConfig,
  timeZone: DateTime.TimeZone,
  { cursor, through }: ReviewRange
) {
  const { redact } = yield* Redactor;
  const start = goalReviewCursorOf(cursor);
  const last = through === undefined ? undefined : goalReviewCursorOf(through);
  const facts = withIds(
    "p",
    yield* factsToReview(
      start.factsAddedThrough,
      last?.factsAddedThrough,
      behavior.maxUnaskedChangesPerRun
    )
  );
  const {
    messages,
    shown,
    last: lastMessage,
  } = yield* messagesToReview({
    after: start.messages,
    through: last?.messages,
    timeZone,
    tokenLimit: behavior.compactionHistoryTokenLimit,
  });
  const storedPlans = yield* (yield* GoalPlans).list;
  const plans = withIds("g", storedPlans);
  const routines = withIds(
    "r",
    (yield* (yield* Routines).list).filter(
      ({ trustLevel }) => trustLevel === "owner"
    )
  );
  const counted = yield* routinesThatCanShowAGoal(storedPlans);
  const shownRoutines = yield* Effect.forEach([...routines], (entry) =>
    reviewedRoutineOf(behavior, entry, counted.has(entry[1].routineId))
  );
  const routineNumbersHash = yield* sha256Hex(
    JSON.stringify(
      shownRoutines.flatMap(({ id, numbers }) =>
        numbers === undefined ? [] : [routines.get(id)?.routineId, numbers]
      )
    )
  );
  const numbersChanged =
    counted.size > 0 && routineNumbersHash !== start.routineNumbersHash;
  return {
    request: {
      profileFacts: [...facts].map(([id, { text }]) => ({
        id,
        text: redact(text),
      })),
      ownerMessages: shown,
      plans: [...plans].map(([id, plan]) => ({
        id,
        goal: plan.goal,
        ...(plan.notesTrustLevel === "owner"
          ? { doneWhen: plan.doneWhen }
          : {}),
        state: plan.state,
        routines: idsWhere(routines, ({ routineId }) =>
          plan.routineIds.includes(routineId)
        ),
      })),
      routines: shownRoutines,
    },
    goals: { facts, messages, plans, routines },
    inputs: facts.size + messages.size + (numbersChanged ? counted.size : 0),
    start,
    end: {
      messages: lastMessage,
      factsAddedThrough:
        [...facts.values()].at(-1)?.addedAt ?? start.factsAddedThrough,
      routineNumbersHash,
    },
  } satisfies GoalInput;
});
