import { DateTime, Effect, Option } from "effect";

import { Journal } from "../journal/journal.ts";
import { estimatedTokensOf } from "../model-gateway/estimated-tokens.ts";
import type { ProactiveMessageKind } from "../personal-agent/storage-values.ts";
import type {
  UnlabelledMessage,
  WindowEnd,
  WindowEndRange,
} from "../proactive/proactive-labels.ts";
import { proactiveMessageKindOf } from "../proactive/proactive-message-kind.ts";
import { ProactiveMessages } from "../proactive/proactive-messages.ts";
import { briefScheduleIdOf } from "../schedule/brief.ts";
import { Schedules } from "../schedule/schedules.ts";
import { localTimeOf } from "../time/local-time.ts";
import type { ReviewedProactiveMessage } from "./outcome-review-request.ts";
import { nextOwnerMessagesOf, sentTextOf } from "./sent-message-texts.ts";

interface InputLimits {
  readonly range: WindowEndRange;
  readonly timeZone: DateTime.TimeZone;
  readonly tokenLimit: number;
  readonly nextOwnerMessageLimit: number;
}

export interface MessageToLabel {
  readonly reviewed: ReviewedProactiveMessage;
  readonly eventId: string;
  readonly kind: ProactiveMessageKind | undefined;
}

export interface OutcomeInput {
  readonly messages: readonly MessageToLabel[];
  readonly end: WindowEnd;
}

const kindOf = Effect.fnUntraced(function* kindOf(
  { scheduleId }: UnlabelledMessage,
  briefId: Option.Option<string>
) {
  if (scheduleId === null) {
    return;
  }
  const schedules = yield* Schedules;
  const schedule = yield* schedules.byId(scheduleId);
  return Option.isNone(schedule)
    ? undefined
    : proactiveMessageKindOf(schedule.value, briefId);
});

export const outcomeInputOf = Effect.fnUntraced(function* outcomeInputOf(
  limits: InputLimits
) {
  const proactiveMessages = yield* ProactiveMessages;
  const briefId = yield* briefScheduleIdOf({ journal: yield* Journal });
  const messages: MessageToLabel[] = [];
  let end = limits.range.after;
  let tokens = 0;
  for (const message of yield* proactiveMessages.unlabelledWithEndedWindow(
    limits.range
  )) {
    const { eventId, windowEndsAt, outcome, sentAt } = message;
    const kind = yield* kindOf(message, briefId);
    const reviewed: ReviewedProactiveMessage = {
      id: `p${messages.length + 1}`,
      ...(kind === undefined ? {} : { kind }),
      sentAt: localTimeOf(DateTime.makeUnsafe(sentAt), limits.timeZone),
      outcome,
      ...(yield* sentTextOf(eventId)),
      nextOwnerMessages: yield* nextOwnerMessagesOf({
        sentAt,
        timeZone: limits.timeZone,
        limit: limits.nextOwnerMessageLimit,
      }),
    };
    tokens += estimatedTokensOf(JSON.stringify(reviewed));
    if (tokens > limits.tokenLimit && messages.length > 0) {
      break;
    }
    messages.push({ reviewed, eventId, kind });
    end = { windowEndsAt, eventId };
  }
  return { messages, end } satisfies OutcomeInput;
});
