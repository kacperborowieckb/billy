import type { ModelMessage } from "ai";
import { Effect, Option } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { Channel } from "../channels/channel.ts";
import { Channels } from "../channels/channels.ts";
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

const isUndone = Effect.fnUntraced(function* isUndone(receiptItemId: string) {
  const undos = yield* ChangeUndos;
  const sequence = sequenceOfReceiptItemId(receiptItemId);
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
      isUndone(offer.receiptItemId).pipe(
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

export const handleUndoPressed = Effect.fnUntraced(function* handleUndoPressed(
  settings: UndoPressSettings,
  event: UndoPressedEvent
) {
  const channel = yield* Channel;
  const conversation = yield* Conversation;
  const inbox = yield* Inbox;
  const progress = yield* TurnProgress;
  const { eventId, pressId, receiptItemId } = event;

  const { notice, receipt } = yield* runUndo(settings, event);
  yield* channel
    .answerPress({ pressId, notice })
    .pipe(Effect.timeoutOption(channelAnswerTimeoutMillis));
  if (Option.isSome(receipt)) {
    yield* conversation.append({
      eventId,
      recordedAs: `${eventId}:undo`,
      rows: [undoneRowOf(receipt.value)],
    });
    yield* recordReceiptMetrics(eventId, receipt);
  }
  if (yield* isUndone(receiptItemId)) {
    yield* showUndone(receiptItemId);
  }
  yield* progress.forgetSettled([eventId]);
  yield* inbox.markDone([event]);
});
