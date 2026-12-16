import { Effect } from "effect";

import { recordGoalsShown } from "../goal-plan/brief-goals.ts";
import { recordClosesShown } from "../night-review/brief-closes.ts";
import { ProactiveMessages } from "../proactive/proactive-messages.ts";
import { recordSkippedRemindersShown } from "../reminder-check/brief-skipped-reminders.ts";
import { deliveryStateOf } from "./delivery.ts";

interface DeliveredProactiveMessage {
  readonly eventId: string;
  readonly responseWindowMillis: number;
  readonly tappedMessageId?: string;
}

export const recordDeliveredProactiveMessage = Effect.fnUntraced(
  function* recordDeliveredProactiveMessage({
    eventId,
    responseWindowMillis,
    tappedMessageId,
  }: DeliveredProactiveMessage) {
    const state = yield* deliveryStateOf(eventId);
    const sentMessageId =
      state._tag === "Sent" ? state.channelMessageId : tappedMessageId;
    if (sentMessageId !== undefined) {
      const proactiveMessages = yield* ProactiveMessages;
      yield* proactiveMessages.recordSent(
        eventId,
        sentMessageId,
        responseWindowMillis
      );
      yield* recordClosesShown(eventId);
      yield* recordGoalsShown(eventId);
      yield* recordSkippedRemindersShown(eventId);
    }
  }
);
