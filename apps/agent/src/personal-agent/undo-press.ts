import type { ModelMessage } from "ai";
import { Effect, Option } from "effect";

import { Grants } from "../approval/grants.ts";
import { Outbox } from "../approval/outbox.ts";
import type { OutboxSend } from "../approval/outbox.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { Channel } from "../channels/channel.ts";
import {
  grantIdOfOfferId,
  jobIdOfKeepGoingOfferId,
  jobIdOfOfferId,
  jobIdOfShowOfferId,
  ownWorkModeOfOfferId,
  sendIdOfOfferId,
  triggerIdOfAcknowledgeOfferId,
  triggerIdOfFixOfferId,
  triggerIdOfKeepWatchingOfferId,
  triggerIdOfStopOfferId,
} from "../channels/undo-offer.ts";
import type { AgentTools } from "../model-gateway/agent-tool.ts";
import { runTappedCall } from "../model-gateway/call-runner.ts";
import { toolOfCall } from "../model-gateway/tool-of-call.ts";
import { ChangeUndos } from "../receipt/change-undos.ts";
import { changesToolName } from "../receipt/changes-tool-names.ts";
import type { ChangeOp } from "../receipt/changes-tool-names.ts";
import { recordReceiptMetrics } from "../receipt/receipt-metrics.ts";
import { everyChange, receiptOf } from "../receipt/receipt.ts";
import type { Receipt } from "../receipt/receipt.ts";
import {
  alreadyUndoneMessage,
  changedSinceMessage,
  unknownReceiptItemMessage,
} from "../receipt/undo-receipt-item-tool.ts";
import { runFacts } from "../run-tools/run-facts.ts";
import { toolsOfRun } from "../run-tools/tools-of-run.ts";
import { AgentStorage } from "./agent-storage.ts";
import { agentToolServices } from "./agent-tool-services.ts";
import { channelAnswerTimeoutMillis } from "./approval-message-edit.ts";
import { Conversation } from "./conversation.ts";
import type { ConversationRow } from "./conversation.ts";
import { goalHelpPressOf } from "./goal-help-press.ts";
import { goalPressOf } from "./goal-press.ts";
import { Inbox } from "./inbox.ts";
import type { UndoPressedEvent } from "./inbox.ts";
import { pressKeepGoing, pressShowJob, pressStopJob } from "./job-press.ts";
import { pressOwnWork } from "./own-work-control.ts";
import { showWhenSettled } from "./settled-offers.ts";
import { TurnProgress } from "./turn-progress.ts";
import {
  pressAcknowledgeWatch,
  pressFixWatch,
  pressKeepWatching,
  pressStopWatch,
} from "./watch-press.ts";

export const undonePressNotice = "Undone";

export const alreadyUndonePressNotice = "This is already undone";

export const changedSincePressNotice =
  "This changed after, so I cannot undo it";

export const goneUndoPressNotice = "This can no longer be undone";

export const failedUndoPressNotice = "I could not undo it. Tap again to retry.";

export const revokedPressNotice = "Revoked";

export const alreadyRevokedPressNotice = "This is already revoked";

export const notSentPressNotice = "Not sent";

export const alreadySentPressNotice = "Already sent";

export const failedSendPressNotice = "This was not sent: it failed";

const noticeOfFailure: Readonly<Record<string, string>> = {
  [alreadyUndoneMessage]: alreadyUndonePressNotice,
  [changedSinceMessage]: changedSincePressNotice,
  [unknownReceiptItemMessage]: goneUndoPressNotice,
};

const undoPressCallId = "undo-press";

const undoInputOf = (itemId: string) => ({
  op: "undo" satisfies ChangeOp,
  itemId,
});

interface UndoPressSettings {
  readonly behavior: BehaviorConfig;
  readonly tools: AgentTools;
}

const undoStepsOf = (
  receiptItemId: string,
  output: unknown
): readonly ModelMessage[] => [
  {
    role: "assistant",
    content: [
      {
        type: "tool-call",
        toolCallId: undoPressCallId,
        toolName: changesToolName,
        input: undoInputOf(receiptItemId),
      },
    ],
  },
  {
    role: "tool",
    content: [
      {
        type: "tool-result",
        toolCallId: undoPressCallId,
        toolName: changesToolName,
        output: { type: "json", value: output as never },
      },
    ],
  },
];

const runUndo = Effect.fnUntraced(function* runUndo(
  { behavior, tools }: UndoPressSettings,
  { eventId, receiptItemId }: UndoPressedEvent
) {
  const turnTools: AgentTools = {
    ...tools,
    ...toolsOfRun({
      facts: runFacts.afterTap,
      eventId,
      services: { ...(yield* agentToolServices), behavior },
      burst: Option.none(),
      answeredBurst: Option.none(),
    }),
  };
  const frozenInput = undoInputOf(receiptItemId);
  const tool = toolOfCall(turnTools, {
    toolName: changesToolName,
    input: frozenInput,
  });
  if (tool === undefined) {
    return yield* Effect.die(new Error("The undo tool is not registered"));
  }
  return yield* runTappedCall({
    tool,
    frozenInput,
    approved: {
      toolCallId: undoPressCallId,
      expectedFingerprint: undefined,
      ownerSummary: undefined,
      questionTurn: { turnEventId: eventId, trustLevel: "owner" },
      recordIds: [],
      serverAnswer: undefined,
    },
  }).pipe(
    Effect.map((output) => ({
      notice: undonePressNotice,
      receipt: receiptOf({
        tools: turnTools,
        steps: undoStepsOf(receiptItemId, output),
        scope: everyChange,
      }),
    })),
    Effect.catchTag("ToolFailed", ({ message }) =>
      Effect.succeed({
        notice: noticeOfFailure[message] ?? failedUndoPressNotice,
        receipt: Option.none<Receipt>(),
      })
    )
  );
});

const undoneRowOf = ({ items }: Receipt): ConversationRow => ({
  kind: "receipt",
  message: {
    role: "assistant",
    content: `(The Owner tapped Undo and code put the change back. ${items
      .flatMap((item) =>
        item.case === "undone" ? [`Undone: ${item.undoneAs}.`] : []
      )
      .join(" ")})`,
  },
  trustLevel: "owner",
  sourceConnections: [],
});

const revokedRowOf = (target: string): ConversationRow => ({
  kind: "receipt",
  message: {
    role: "assistant",
    content: `(The Owner tapped Revoke. A send to ${target} that was allowed always now asks the Owner again.)`,
  },
  trustLevel: "owner",
  sourceConnections: [],
});

const pressRevoke = Effect.fnUntraced(function* pressRevoke(
  eventId: string,
  grantId: string
) {
  const conversation = yield* Conversation;
  const grants = yield* Grants;
  const { database } = yield* AgentStorage;
  const revoked = yield* database.transaction(() =>
    grants.revoke(grantId).pipe(
      Effect.tap(
        Option.match({
          onNone: () => Effect.void,
          onSome: ({ target }) =>
            conversation.append({
              eventId,
              recordedAs: `${eventId}:revoke`,
              rows: [revokedRowOf(target)],
            }),
        })
      )
    )
  );
  return Option.isSome(revoked)
    ? revokedPressNotice
    : alreadyRevokedPressNotice;
});

const notSentRowOf = ({
  tool,
  catalogId,
  target,
}: OutboxSend): ConversationRow => ({
  kind: "receipt",
  message: {
    role: "assistant",
    content: `(The Owner tapped Undo. Code did not send ${tool} (${catalogId}) to ${target}.)`,
  },
  trustLevel: "owner",
  sourceConnections: [],
});

const noticeOfSend = (send: OutboxSend, pressId: string) => {
  switch (send.state) {
    case "cancelled": {
      return send.cancelledByPress === pressId
        ? notSentPressNotice
        : alreadyUndonePressNotice;
    }
    case "failed": {
      return failedSendPressNotice;
    }
    default: {
      return alreadySentPressNotice;
    }
  }
};

const pressQueuedSend = Effect.fnUntraced(function* pressQueuedSend(
  eventId: string,
  pressId: string,
  sendId: number
) {
  const outbox = yield* Outbox;
  const conversation = yield* Conversation;
  yield* outbox.cancel(sendId, pressId);
  const send = yield* outbox.find(sendId);
  if (Option.isNone(send)) {
    return goneUndoPressNotice;
  }
  const notice = noticeOfSend(send.value, pressId);
  if (notice === notSentPressNotice) {
    yield* conversation.append({
      eventId,
      recordedAs: `${eventId}:undo`,
      rows: [notSentRowOf(send.value)],
    });
  }
  return notice;
});

const undoItemOfSentSend = Effect.fnUntraced(function* undoItemOfSentSend(
  sendId: number
) {
  const send = yield* (yield* Outbox).find(sendId);
  if (Option.isNone(send) || send.value.state !== "sent") {
    return Option.none<string>();
  }
  const undo = yield* (yield* ChangeUndos).ofCall(
    send.value.eventId,
    send.value.toolCallId
  );
  return Option.map(undo, ({ itemId }) => itemId);
});

const pressSendOrItsUndo = Effect.fnUntraced(function* pressSendOrItsUndo(
  settings: UndoPressSettings,
  event: UndoPressedEvent,
  sendId: number
) {
  const undoItem = yield* undoItemOfSentSend(sendId);
  if (Option.isSome(undoItem)) {
    yield* pressUndo(settings, { ...event, receiptItemId: undoItem.value });
    return;
  }
  yield* answerPress(
    event.pressId,
    yield* pressQueuedSend(event.eventId, event.pressId, sendId)
  );
});

const answerPress = (pressId: string, notice: string) =>
  Channel.pipe(
    Effect.flatMap((channel) => channel.answerPress({ pressId, notice })),
    Effect.timeoutOption(channelAnswerTimeoutMillis)
  );

const pressUndo = Effect.fnUntraced(function* pressUndo(
  settings: UndoPressSettings,
  event: UndoPressedEvent
) {
  const conversation = yield* Conversation;
  const { eventId, pressId } = event;
  const { notice, receipt } = yield* runUndo(settings, event);
  yield* answerPress(pressId, notice);
  if (Option.isSome(receipt)) {
    yield* conversation.append({
      eventId,
      recordedAs: `${eventId}:undo`,
      rows: [undoneRowOf(receipt.value)],
    });
    yield* recordReceiptMetrics(eventId, receipt);
  }
});

export const handleUndoPressed = Effect.fnUntraced(function* handleUndoPressed(
  settings: UndoPressSettings,
  event: UndoPressedEvent
) {
  const inbox = yield* Inbox;
  const progress = yield* TurnProgress;
  const { eventId, pressId, receiptItemId } = event;
  const grantId = grantIdOfOfferId(receiptItemId);
  const sendId = sendIdOfOfferId(receiptItemId);
  const jobId = jobIdOfOfferId(receiptItemId);
  const keepGoingJobId = jobIdOfKeepGoingOfferId(receiptItemId);
  const shownJobId = jobIdOfShowOfferId(receiptItemId);
  const stoppedTriggerId = triggerIdOfStopOfferId(receiptItemId);
  const keptTriggerId = triggerIdOfKeepWatchingOfferId(receiptItemId);

  const fixedTriggerId = triggerIdOfFixOfferId(receiptItemId);
  const acknowledgedTriggerId = triggerIdOfAcknowledgeOfferId(receiptItemId);
  const goalPress = goalPressOf(eventId, receiptItemId);
  const goalHelpPress = goalHelpPressOf({ behavior: settings.behavior, event });

  const ownWorkMode = ownWorkModeOfOfferId(receiptItemId);

  if (Option.isSome(ownWorkMode)) {
    yield* answerPress(
      pressId,
      yield* pressOwnWork(eventId, ownWorkMode.value)
    );
  } else if (Option.isSome(goalHelpPress)) {
    yield* answerPress(pressId, yield* goalHelpPress.value);
  } else if (Option.isSome(goalPress)) {
    yield* answerPress(pressId, yield* goalPress.value);
  } else if (Option.isSome(fixedTriggerId)) {
    yield* answerPress(
      pressId,
      yield* pressFixWatch(eventId, event.conversationId, fixedTriggerId.value)
    );
  } else if (Option.isSome(acknowledgedTriggerId)) {
    yield* answerPress(
      pressId,
      yield* pressAcknowledgeWatch(acknowledgedTriggerId.value)
    );
  } else if (Option.isSome(stoppedTriggerId)) {
    yield* answerPress(
      pressId,
      yield* pressStopWatch(eventId, stoppedTriggerId.value)
    );
  } else if (Option.isSome(keptTriggerId)) {
    yield* answerPress(
      pressId,
      yield* pressKeepWatching(settings.behavior, eventId, keptTriggerId.value)
    );
  } else if (Option.isSome(keepGoingJobId)) {
    yield* answerPress(
      pressId,
      yield* pressKeepGoing(settings.behavior, eventId, keepGoingJobId.value)
    );
  } else if (Option.isSome(shownJobId)) {
    yield* answerPress(pressId, yield* pressShowJob(event, shownJobId.value));
  } else if (Option.isSome(jobId)) {
    yield* answerPress(
      pressId,
      yield* pressStopJob(settings.behavior, eventId, jobId.value)
    );
  } else if (Option.isSome(sendId)) {
    yield* pressSendOrItsUndo(settings, event, sendId.value);
  } else if (Option.isSome(grantId)) {
    yield* answerPress(pressId, yield* pressRevoke(eventId, grantId.value));
  } else {
    yield* pressUndo(settings, event);
  }
  yield* showWhenSettled(receiptItemId);
  yield* progress.forgetSettled([eventId]);
  yield* inbox.markDone([event]);
});
