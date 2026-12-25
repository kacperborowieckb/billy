import { Effect, Option } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import type { TrustLevel } from "../notes/note.ts";
import { isRunHeld } from "../own-work/own-work-state.ts";
import type { OwnerId } from "../owner-id.ts";
import { decideCheckIn } from "../proactive/proactive-gate.ts";
import { ProactiveMessages } from "../proactive/proactive-messages.ts";
import { factsOfScheduleAction } from "../run-tools/facts-of-run.ts";
import { runFacts } from "../run-tools/run-facts.ts";
import type { Schedule } from "../schedule/schedule.ts";
import { send } from "./delivery.ts";
import { recordProactiveMessageSent } from "./fired-proactive.ts";
import type { ScheduleFiredEvent } from "./inbox.ts";
import { recordDeliveredProactiveMessage } from "./proactive-delivery.ts";
import { sideSessionToolsOf } from "./side-session-tools.ts";
import { replied } from "./stored-turn.ts";
import { TurnProgress } from "./turn-progress.ts";
import { sideSession } from "./turn-session.ts";
import { writeBackMarkerOf } from "./write-back.ts";

export interface FiredQuietLook {
  readonly ownerId: OwnerId;
  readonly behavior: BehaviorConfig;
  readonly event: ScheduleFiredEvent;
}

interface GoalMessage {
  readonly text: string;
  readonly trustLevel: TrustLevel;
}

export const mayGoalMessageGo = Effect.fnUntraced(function* mayGoalMessageGo(
  behavior: BehaviorConfig
) {
  return (
    (yield* decideCheckIn(behavior))._tag === "Send" &&
    !(yield* isRunHeld(factsOfScheduleAction.QuietLook.startedBy))
  );
});

export const sendGoalMessage = Effect.fnUntraced(function* sendGoalMessage(
  { ownerId, behavior, event }: FiredQuietLook,
  text: string
) {
  yield* (yield* ProactiveMessages).plan(event.eventId, []);
  const delivery = yield* send(event, text);
  if (delivery._tag === "Confirmed") {
    yield* recordDeliveredProactiveMessage({
      eventId: event.eventId,
      responseWindowMillis: behavior.proactiveResponseWindowMillis,
    });
    yield* recordProactiveMessageSent(ownerId, event.eventId, 0);
  }
});

export const rememberGoalMessage = Effect.fnUntraced(
  function* rememberGoalMessage(
    { behavior, event }: FiredQuietLook,
    schedule: Schedule,
    { text, trustLevel }: GoalMessage
  ) {
    const progress = yield* TurnProgress;
    const session = sideSession({
      toolsFor: sideSessionToolsOf(behavior, runFacts.messageAfterLook),
      marker: yield* progress.keepWriteBackMarker(
        event.eventId,
        yield* writeBackMarkerOf(behavior, event, Option.some(schedule))
      ),
      promptTrustLevel: "owner",
    });
    yield* session.commit({
      eventId: event.eventId,
      inputs: [],
      steps: [],
      ending: replied(text),
      trustLevel,
      ownTrustLevel: trustLevel,
    });
  }
);
