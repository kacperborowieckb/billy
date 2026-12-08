import type { ModelMessage } from "ai";
import { Effect, Option } from "effect";

import { Grants } from "../approval/grants.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { Channel } from "../channels/channel.ts";
import { Channels } from "../channels/channels.ts";
import { grantIdOfOfferId } from "../channels/undo-offer.ts";
import type { AgentTools } from "../model-gateway/agent-tool.ts";
import { toolNamed } from "../model-gateway/agent-tool.ts";
import {
  ChangeUndos,
  sequenceOfReceiptItemId,
} from "../receipt/change-undos.ts";
import { recordReceiptMetrics } from "../receipt/receipt-metrics.ts";
import { everyChange, receiptOf } from "../receipt/receipt.ts";
import type { Receipt } from "../receipt/receipt.ts";
import { UndoMessages } from "../receipt/undo-messages.ts";
import {
  alreadyUndoneMessage,
  changedSinceMessage,
  undoReceiptItemToolName,
  unknownReceiptItemMessage,
} from "../receipt/undo-receipt-item-tool.ts";
import { AgentStorage } from "./agent-storage.ts";
import { agentToolServices } from "./agent-tool-services.ts";
import {
  channelAnswerTimeoutMillis,
  editedWithRetry,
} from "./approval-message-edit.ts";
import { Conversation } from "./conversation.ts";
import type { ConversationRow } from "./conversation.ts";
import { Inbox } from "./inbox.ts";
import type { UndoPressedEvent } from "./inbox.ts";
import { mainConversationTools } from "./owner-message-tools.ts";
import { TurnProgress } from "./turn-progress.ts";

export const undonePressNotice = "Undone";

export const alreadyUndonePressNotice = "This is already undone";

export const changedSincePressNotice =
  "This changed after, so I cannot undo it";

export const goneUndoPressNotice = "This can no longer be undone";

export const failedUndoPressNotice = "I could not undo it. Tap again to retry.";

export const revokedPressNotice = "Revoked";

export const alreadyRevokedPressNotice = "This is already revoked";

const noticeOfFailure: Readonly<Record<string, string>> = {
  [alreadyUndoneMessage]: alreadyUndonePressNotice,
  [changedSinceMessage]: changedSincePressNotice,
  [unknownReceiptItemMessage]: goneUndoPressNotice,
};

const undoPressCallId = "undo-press";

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
        toolName: undoReceiptItemToolName,
        input: { itemId: receiptItemId },
      },
    ],
  },
  {
    role: "tool",
    content: [
      {
        type: "tool-result",
        toolCallId: undoPressCallId,
        toolName: undoReceiptItemToolName,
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
    ...mainConversationTools(
      { burst: Option.none(), eventId, answeredBurst: Option.none() },
      { ...(yield* agentToolServices), behavior }
    ),
  };
  const tool = toolNamed(turnTools, undoReceiptItemToolName);
  if (tool === undefined) {
    return yield* Effect.die(new Error("The undo tool is not registered"));
  }
  return yield* tool
    .executeApproved(
      { itemId: receiptItemId },
      {
        toolCallId: undoPressCallId,
        expectedFingerprint: undefined,
        ownerSummary: undefined,
        questionTurn: { turnEventId: eventId, trustLevel: "owner" },
        serverAnswer: undefined,
      }
    )
    .pipe(
      Effect.map((output) => ({
        notice: undonePressNotice,
        receipt: receiptOf({
          tools: turnTools,
          steps: undoStepsOf(receiptItemId, output),
          scope: everyChange,
          maxItems: behavior.maxReceiptItems,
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

const isSettled = Effect.fnUntraced(function* isSettled(offerId: string) {
  const grantId = grantIdOfOfferId(offerId);
  if (Option.isSome(grantId)) {
    const live = yield* (yield* Grants).listLive;
    return live.every((grant) => grant.grantId !== grantId.value);
  }
  const undos = yield* ChangeUndos;
  const sequence = sequenceOfReceiptItemId(offerId);
  if (Option.isNone(sequence)) {
    return false;
  }
  const recorded = yield* undos.find(sequence.value);
  return Option.isSome(recorded) && recorded.value.undone;
});

const showUndone = Effect.fnUntraced(function* showUndone(
  receiptItemId: string
) {
  const channels = yield* Channels;
  const messages = yield* (yield* UndoMessages).offering(receiptItemId);
  for (const message of messages) {
    const offers = yield* Effect.forEach(message.offers, (offer) =>
      isSettled(offer.receiptItemId).pipe(
        Effect.map((undone) =>
          undone ? { ...offer, undone: true as const } : offer
        )
      )
    );
    const edited = yield* editedWithRetry(() =>
      channels.adapterOf(message.channel).editUndoMessage({
        conversationId: message.conversationId,
        channelMessageId: message.channelMessageId,
        text: message.text,
        undoOffers: offers,
      })
    );
    if (edited._tag === "Failed") {
      yield* Effect.logWarning("The Receipt message was not edited", {
        receiptItemId,
        channel: message.channel,
        reason: edited.reason,
      });
    }
  }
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

  yield* Option.match(grantId, {
    onNone: () => pressUndo(settings, event),
    onSome: (id) =>
      pressRevoke(eventId, id).pipe(
        Effect.flatMap((notice) => answerPress(pressId, notice))
      ),
  });
  if (yield* isSettled(receiptItemId)) {
    yield* showUndone(receiptItemId);
  }
  yield* progress.forgetSettled([eventId]);
  yield* inbox.markDone([event]);
});
