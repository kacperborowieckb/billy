import { Array as Arr, DateTime, Effect, Option, Schema } from "effect";

import { askFact } from "./ask-fact.ts";
import type { MemoryInReview } from "./memory-change-check.ts";
import { memoryCursorOf } from "./memory-cursor.ts";
import {
  MemoryChangeSchema,
  MemoryReviewAnswerSchema,
} from "./memory-review-answer.ts";
import type { MemoryChange } from "./memory-review-answer.ts";
import { memoryInputOf } from "./memory-review-input.ts";
import { memoryReviewInstructions } from "./memory-review-instructions.ts";
import { MemoryReviewRequestSchema } from "./memory-review-request.ts";
import { NightReviewStore } from "./night-review-store.ts";
import type { NightReviewRun, ReviewRange } from "./review-step.ts";
import { saveFact } from "./save-fact.ts";

const encodeRequest = Schema.encodeSync(
  Schema.fromJsonString(MemoryReviewRequestSchema)
);

const decodeAnswer = Schema.decodeUnknownEffect(
  Schema.fromJsonString(MemoryReviewAnswerSchema)
);

const decodeChange = Schema.decodeUnknownOption(MemoryChangeSchema);

const makeChange = Effect.fnUntraced(function* makeChange(
  { event }: NightReviewRun,
  memory: MemoryInReview,
  change: MemoryChange
) {
  switch (change.kind) {
    case "save": {
      const store = yield* NightReviewStore;
      const made = yield* saveFact(memory, change);
      if (Option.isNone(made)) {
        return false;
      }
      yield* store.recordChange({
        ...made.value,
        runEventId: event.eventId,
        kind: change.kind,
      });
      return true;
    }
    case "ask": {
      return yield* askFact(memory, change);
    }
    default: {
      return change satisfies never;
    }
  }
});

const applyMemoryAnswer = Effect.fnUntraced(function* applyMemoryAnswer(
  run: NightReviewRun,
  memory: MemoryInReview,
  answer: string
) {
  const { changes } = yield* decodeAnswer(answer.trim());
  const made: Record<string, number> = {};
  let dropped = 0;
  for (const listed of changes) {
    const change = decodeChange(listed);
    if (Option.isNone(change)) {
      dropped += 1;
      continue;
    }
    const { kind } = change.value;
    const madeOfKind = made[kind] ?? 0;
    if (
      madeOfKind < run.behavior.maxUnaskedChangesPerRun &&
      (yield* makeChange(run, memory, change.value))
    ) {
      made[kind] = madeOfKind + 1;
    } else {
      dropped += 1;
    }
  }
  return { changes: made, dropped };
});

const nextMemoryBatch = Effect.fnUntraced(function* nextMemoryBatch(
  run: NightReviewRun,
  { cursor, through }: ReviewRange
) {
  const input = yield* memoryInputOf({
    range: {
      after: memoryCursorOf(cursor).messages,
      through:
        through === undefined ? undefined : memoryCursorOf(through).messages,
    },
    timeZone: run.schedule.repeat?.timeZone ?? DateTime.zoneMakeOffset(0),
    tokenLimit: run.behavior.compactionHistoryTokenLimit,
  });
  const inputs = input.request.ownerMessages.length;
  if (inputs === 0) {
    return Option.none();
  }
  return Option.some({
    end: { messages: input.lastMessage },
    inputs,
    system: memoryReviewInstructions(run.behavior),
    requests: Arr.of(encodeRequest(input.request)),
    apply: ([answer]: Arr.NonEmptyReadonlyArray<string>) =>
      applyMemoryAnswer(run, input.memory, answer),
  });
});

export const memoryReview = {
  name: "memory",
  task: "memory_review",
  nextBatch: nextMemoryBatch,
} as const;
