import { Array as Arr, Data, DateTime, Effect, Option, Schema } from "effect";

import { ProactiveMessages } from "../proactive/proactive-messages.ts";
import { outcomeCursorOf } from "./outcome-cursor.ts";
import { labelOfAnswer } from "./outcome-review-answer.ts";
import { outcomeInputOf } from "./outcome-review-input.ts";
import type { MessageToLabel } from "./outcome-review-input.ts";
import { outcomeReviewInstructions } from "./outcome-review-instructions.ts";
import { OutcomeReviewRequestSchema } from "./outcome-review-request.ts";
import type { NightReviewRun, ReviewRange } from "./review-step.ts";

const encodeRequest = Schema.encodeSync(
  Schema.fromJsonString(OutcomeReviewRequestSchema)
);

class NoLabelInAnswers extends Data.TaggedError("NoLabelInAnswers")<
  Record<never, never>
> {}

const recordLabels = Effect.fnUntraced(function* recordLabels(
  messages: Arr.NonEmptyReadonlyArray<MessageToLabel>,
  answers: Arr.NonEmptyReadonlyArray<string>
) {
  const proactiveMessages = yield* ProactiveMessages;
  const labels = yield* Effect.forEach(
    Arr.zip(messages, answers),
    ([{ reviewed }, answer]) => labelOfAnswer(answer, reviewed.id)
  );
  const dropped = labels.filter(Option.isNone).length;
  if (dropped === labels.length) {
    return yield* new NoLabelInAnswers();
  }
  const recorded: Record<string, number> = {};
  for (const [{ eventId, kind }, answered] of Arr.zip(messages, labels)) {
    const label = Option.getOrElse(answered, () => "unclear" as const);
    yield* proactiveMessages.recordLabel({ eventId, label, kind });
    recorded[label] = (recorded[label] ?? 0) + 1;
  }
  return { changes: recorded, dropped };
});

const nextOutcomeBatch = Effect.fnUntraced(function* nextOutcomeBatch(
  { behavior, schedule }: NightReviewRun,
  { cursor, through }: ReviewRange
) {
  const input = yield* outcomeInputOf({
    range: {
      after: outcomeCursorOf(cursor),
      through: through === undefined ? undefined : outcomeCursorOf(through),
    },
    timeZone: schedule.repeat?.timeZone ?? DateTime.zoneMakeOffset(0),
    tokenLimit: behavior.compactionHistoryTokenLimit,
    nextOwnerMessageLimit: behavior.sideSessionRecentChatMessages,
  });
  const { messages } = input;
  if (!Arr.isReadonlyArrayNonEmpty(messages)) {
    return Option.none();
  }
  return Option.some({
    end: { ...input.end },
    inputs: messages.length,
    system: outcomeReviewInstructions,
    requests: Arr.map(messages, ({ reviewed }) =>
      encodeRequest({ proactiveMessage: reviewed })
    ),
    apply: (answers: Arr.NonEmptyReadonlyArray<string>) =>
      recordLabels(messages, answers),
  });
});

export const outcomeReview = {
  name: "outcomes",
  task: "outcome_review",
  nextBatch: nextOutcomeBatch,
} as const;
