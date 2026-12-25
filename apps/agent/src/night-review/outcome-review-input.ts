import { DateTime, Effect } from "effect";

import { Journal } from "../journal/journal.ts";
import { estimatedTokensOf } from "../model-gateway/estimated-tokens.ts";
import type { ProactiveMessageKind } from "../personal-agent/storage-values.ts";
import { kindOfFiredSchedule } from "../proactive/kind-of-fired-schedule.ts";
import type {
  WindowEnd,
  WindowEndRange,
} from "../proactive/proactive-labels.ts";
import { ProactiveMessages } from "../proactive/proactive-messages.ts";
import { everyBriefScheduleIdOf } from "../schedule/brief.ts";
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

export const outcomeInputOf = Effect.fnUntraced(function* outcomeInputOf(
  limits: InputLimits
) {
  const proactiveMessages = yield* ProactiveMessages;
  const briefIds = yield* everyBriefScheduleIdOf({ journal: yield* Journal });
  const messages: MessageToLabel[] = [];
  let end = limits.range.after;
  let tokens = 0;
  for (const message of yield* proactiveMessages.unlabelledWithEndedWindow(
    limits.range
  )) {
    const { eventId, windowEndsAt, outcome, sentAt } = message;
    const kind = yield* kindOfFiredSchedule(message.scheduleId, briefIds);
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
