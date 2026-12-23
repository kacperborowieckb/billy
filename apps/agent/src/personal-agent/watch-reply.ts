import { Effect, Option, Schema } from "effect";

import { approvalRequestOf } from "../approval/approval-request.ts";
import { holdsStoredActions } from "../approval/pending-approval.ts";
import type { PendingApproval } from "../approval/pending-approval.ts";
import {
  draftApprovalOf,
  PendingApprovals,
} from "../approval/pending-approvals.ts";
import type { DraftApproval } from "../approval/pending-approvals.ts";
import { storedScriptNotStartedText } from "../stored-script/stored-script-card-tools.ts";
import {
  lookForStoredScriptToolName,
  startStoredScriptToolName,
} from "../stored-script/stored-script-values.ts";
import { watchNotSetUpText } from "../trigger/trigger-text.ts";
import {
  lookForWatchToolName,
  startWatchToolName,
} from "../trigger/trigger-values.ts";
import { WatchCardOutputSchema } from "../trigger/watch-card-tools.ts";
import { replyWithCodeLine } from "./code-reply.ts";
import { sendConnectButtons } from "./connect-buttons.ts";
import { Conversation } from "./conversation.ts";
import { sendWithApprovals } from "./delivery-send.ts";
import { deliveryStateOf, fail } from "./delivery.ts";
import { Inbox } from "./inbox.ts";
import type { ApprovalAnsweredEvent } from "./inbox.ts";
import { sendFailureOf } from "./turn-failure.ts";

const decodeOutput = Schema.decodeUnknownOption(
  Schema.fromJsonString(WatchCardOutputSchema)
);

const notDoneTextOfCard: ReadonlyMap<string, string> = new Map([
  [lookForWatchToolName, watchNotSetUpText],
  [startWatchToolName, watchNotSetUpText],
  [lookForStoredScriptToolName, storedScriptNotStartedText],
  [startStoredScriptToolName, storedScriptNotStartedText],
]);

export const isWatchCard = (approval: PendingApproval) =>
  !holdsStoredActions(approval) && notDoneTextOfCard.has(approval.toolName);

const notDoneTextOf = (approval: PendingApproval) =>
  (holdsStoredActions(approval)
    ? undefined
    : notDoneTextOfCard.get(approval.toolName)) ?? watchNotSetUpText;

const lineOf = (approval: PendingApproval) =>
  decodeOutput(approval.result).pipe(
    Option.map(({ line }) => line),
    Option.getOrElse(() => notDoneTextOf(approval))
  );

interface WatchReply {
  readonly event: ApprovalAnsweredEvent;
  readonly approval: PendingApproval;
}

const replyWithCard = Effect.fnUntraced(function* replyWithCard(
  { event, approval }: WatchReply,
  first: DraftApproval
) {
  const inbox = yield* Inbox;
  const conversation = yield* Conversation;
  const pendingApprovals = yield* PendingApprovals;
  const text = lineOf(approval);
  const delivery = yield* sendWithApprovals({
    event,
    text,
    approvals: [approvalRequestOf(first)],
    replyTo: event,
  });
  if (delivery._tag === "Failed") {
    yield* pendingApprovals.dropDrafts(event.eventId);
    yield* fail(event, "reply", sendFailureOf(delivery));
    return;
  }
  yield* conversation.append({
    eventId: event.eventId,
    recordedAs: `${event.eventId}:watch-card`,
    rows: [
      {
        kind: "receipt",
        message: { role: "assistant", content: text },
        trustLevel: approval.trustLevel,
        sourceConnections: [],
      },
    ],
  });
  yield* inbox.markDone([event]);
});

export const answerWithWatchReply = Effect.fnUntraced(function* answerWatch(
  reply: WatchReply
) {
  const { event, approval } = reply;
  if (!isWatchCard(approval)) {
    return false;
  }
  const pendingApprovals = yield* PendingApprovals;
  const card = (yield* pendingApprovals.forTurn(event.eventId)).find(
    ({ state }) => state === "draft"
  );
  const delivered = yield* deliveryStateOf(event.eventId);
  if (card !== undefined && delivered._tag === "Unsent") {
    yield* replyWithCard(reply, draftApprovalOf(card));
    return true;
  }
  yield* replyWithCodeLine({
    event,
    recordedAs: "watch-reply",
    text: Effect.succeed(lineOf(approval)),
    trustLevel: approval.trustLevel,
  });
  yield* sendConnectButtons(event, event, "Confirmed");
  return true;
});
