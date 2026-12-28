import { Effect } from "effect";

import type { OwnerId } from "../owner-id.ts";
import { handleApprovalAnswered } from "./approval-answer.ts";
import type { ApprovalAnswerSettings } from "./approved-call.ts";
import { inChannel } from "./channel-of-event.ts";
import type { InboxEvent } from "./inbox.ts";
import { startOnboarding, startsOnboarding } from "./onboarding-turns.ts";
import { handleUndoPressed } from "./undo-press.ts";

export const handleOwnerTap = Effect.fnUntraced(function* handleOwnerTap(
  ownerId: OwnerId,
  settings: ApprovalAnswerSettings,
  event: InboxEvent
) {
  if (startsOnboarding(event)) {
    yield* startOnboarding(event).pipe(inChannel(event.channel));
  }
  if (event._tag === "UndoPressed") {
    yield* handleUndoPressed(settings, event).pipe(inChannel(event.channel));
  }
  if (event._tag === "ApprovalAnswered") {
    yield* handleApprovalAnswered(ownerId, settings, event).pipe(
      inChannel(event.channel)
    );
  }
});
