import { DateTime, Effect, Option, Schema } from "effect";

import type { MemoryInReview } from "./memory-change-check.ts";
import { memoryCursorOf } from "./memory-cursor.ts";
import { MemoryReviewAnswerSchema } from "./memory-review-answer.ts";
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

const makeChange = (memory: MemoryInReview, change: MemoryChange) => {
  switch (change.kind) {
    case "save": {
      return saveFact(memory, change);
    }
    default: {
      return change.kind satisfies never;
    }
  }
};

const applyMemoryAnswer = Effect.fnUntraced(function* applyMemoryAnswer(
  { behavior, event }: NightReviewRun,
  memory: MemoryInReview,
  answer: string
) {
  const store = yield* NightReviewStore;
  const { changes } = yield* decodeAnswer(answer.trim());
  const made: Record<string, number> = {};
  let dropped = 0;
  for (const change of changes) {
    const madeOfKind = made[change.kind] ?? 0;
    const attempt =
      madeOfKind < behavior.maxUnaskedChangesPerRun
        ? yield* makeChange(memory, change)
        : Option.none();
    if (Option.isNone(attempt)) {
      dropped += 1;
      continue;
    }
    yield* store.recordChange({
      ...attempt.value,
      runEventId: event.eventId,
      kind: change.kind,
    });
    made[change.kind] = madeOfKind + 1;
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
    request: encodeRequest(input.request),
    apply: (answer: string) => applyMemoryAnswer(run, input.memory, answer),
  });
});

export const memoryReview = {
  name: "memory",
  task: "memory_review",
  nextBatch: nextMemoryBatch,
} as const;
