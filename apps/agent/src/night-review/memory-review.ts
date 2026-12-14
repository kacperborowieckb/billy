import { Array as Arr, DateTime, Effect, Option, Schema } from "effect";

import { closingObjectOf } from "../model-gateway/closing-object.ts";
import type { NotePosition } from "../notes/notes.ts";
import { askFact } from "./ask-fact.ts";
import { closeLoop } from "./close-loop.ts";
import type { MadeChange, MemoryInReview } from "./memory-change-check.ts";
import { memoryCursorOf } from "./memory-cursor.ts";
import type { MemoryCursor } from "./memory-cursor.ts";
import {
  MemoryChangeSchema,
  MemoryReviewAnswerSchema,
} from "./memory-review-answer.ts";
import type { MemoryChange } from "./memory-review-answer.ts";
import { memoryInputOf } from "./memory-review-input.ts";
import { memoryReviewInstructions } from "./memory-review-instructions.ts";
import { MemoryReviewRequestSchema } from "./memory-review-request.ts";
import { NightReviewStore } from "./night-review-store.ts";
import type { NightReviewChangeKind } from "./night-review-values.ts";
import { replaceNote } from "./replace-note.ts";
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
  const store = yield* NightReviewStore;
  const recordMade = Effect.fnUntraced(function* recordMade(
    kind: NightReviewChangeKind,
    made: Option.Option<MadeChange>
  ) {
    if (Option.isNone(made)) {
      return false;
    }
    yield* store.recordChange({
      ...made.value,
      runEventId: event.eventId,
      kind,
    });
    return true;
  });
  switch (change.kind) {
    case "save": {
      return yield* recordMade(change.kind, yield* saveFact(memory, change));
    }
    case "replace": {
      return yield* recordMade(
        change.kind,
        yield* replaceNote(memory, change, event.eventId)
      );
    }
    case "close": {
      return yield* recordMade(
        change.kind,
        yield* closeLoop(memory, change, event.eventId)
      );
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
  const { changes } = yield* decodeAnswer(closingObjectOf(answer));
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

const beforeEveryNote: NotePosition = { checkedAt: "", noteId: "" };

const cursorOf = (
  messages: number,
  notes: MemoryCursor["notes"]
): MemoryCursor => ({ messages, ...(notes === undefined ? {} : { notes }) });

const nextMemoryBatch = Effect.fnUntraced(function* nextMemoryBatch(
  run: NightReviewRun,
  { cursor, through }: ReviewRange
) {
  const start = memoryCursorOf(cursor);
  const last = through === undefined ? undefined : memoryCursorOf(through);
  const input = yield* memoryInputOf({
    range: { after: start.messages, through: last?.messages },
    noteRange: {
      after: start.notes,
      through: last === undefined ? undefined : (last.notes ?? beforeEveryNote),
    },
    timeZone: run.schedule.repeat?.timeZone ?? DateTime.zoneMakeOffset(0),
    tokenLimit: run.behavior.compactionHistoryTokenLimit,
  });
  const { inputs, end } = input;
  if (inputs === 0) {
    const store = yield* NightReviewStore;
    yield* store.moveCursor("memory", end);
    return Option.none();
  }
  return Option.some({
    end,
    inputs,
    system: memoryReviewInstructions(run.behavior),
    requests: Arr.of(encodeRequest(input.request)),
    apply: ([answer]: Arr.NonEmptyReadonlyArray<string>) =>
      applyMemoryAnswer(run, input.memory, answer).pipe(
        Effect.map((applied) => {
          const mayHoldMoreDuplicates =
            (applied.changes["replace"] ?? 0) >=
            run.behavior.maxUnaskedChangesPerRun;
          return {
            ...applied,
            cursor: cursorOf(
              end.messages,
              mayHoldMoreDuplicates ? start.notes : end.notes
            ),
          };
        })
      ),
  });
});

export const memoryReview = {
  name: "memory",
  task: "memory_review",
  nextBatch: nextMemoryBatch,
} as const;
