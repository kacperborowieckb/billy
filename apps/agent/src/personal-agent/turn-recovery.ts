import type { TranscriptItem } from "@repo/contracts/transcript";
import type { ModelMessage } from "ai";
import { Effect, Option } from "effect";

import { PendingApprovals } from "../approval/pending-approvals.ts";
import { appChannelName } from "../channels/app/mobile-channel.ts";
import type { CostLimitWindow } from "../cost-limit/cost-limit-setting.ts";
import { DisplayTranscript } from "../display-transcript/display-transcript.ts";
import { Journal } from "../journal/journal.ts";
import type { JournalEntry } from "../journal/journal.ts";
import type { TrustLevel } from "../notes/note.ts";
import { AgentStorage } from "./agent-storage.ts";
import { burstInputs, newestEventOf, trustLevelOfBurst } from "./burst.ts";
import type { Burst } from "./burst.ts";
import { sendReaction } from "./delivery-reaction.ts";
import {
  deliveryStateOfEntries,
  failOutsideModelTurn,
  failureNoticeText,
  recordUnconfirmedSend,
  sendFailureNotice,
} from "./delivery.ts";
import type { DeliveryState } from "./delivery.ts";
import { inputMessageOf } from "./event-message.ts";
import { Inbox } from "./inbox.ts";
import type { InboxEvent } from "./inbox.ts";
import type { FailedTurnKind, FailureKind } from "./storage-values.ts";
import { reacted, replied, silent, unanswered } from "./stored-turn.ts";
import type { TurnEnding } from "./stored-turn.ts";
import { sendFailureOf, unconfirmedSend } from "./turn-failure.ts";
import { TurnProgress } from "./turn-progress.ts";
import { mainConversation } from "./turn-session.ts";
import type { TurnSession } from "./turn-session.ts";

const endingOf = (state: DeliveryState): TurnEnding => {
  switch (state._tag) {
    case "Sent": {
      if (state.reaction !== undefined) {
        return reacted;
      }
      return state.text === undefined ? unanswered : replied(state.text);
    }
    case "ReactionUnconfirmed": {
      return reacted;
    }
    case "Silent": {
      return silent;
    }
    default: {
      return unanswered;
    }
  }
};

const recordConversation = Effect.fnUntraced(function* recordConversation(
  event: InboxEvent,
  state: DeliveryState,
  { session, inputs, trustLevel }: RecoveredTurn
) {
  const progress = yield* TurnProgress;
  yield* session.commit({
    eventId: event.eventId,
    turnContext: (yield* progress.turnContextFor(event.eventId))?.text,
    inputs: inputs ?? [yield* inputMessageOf(event)],
    steps: yield* progress.completedFor(event.eventId),
    ending: endingOf(state),
    trustLevel,
    ownTrustLevel: trustLevel,
  });
});

interface SkippedScheduledTask {
  readonly dailyCostBudgetUsd?: number;
  readonly costSpentUsd?: number;
  readonly ownerCostLimitWindow?: CostLimitWindow;
}

interface RecoveredTurn {
  readonly session: TurnSession;
  readonly trustLevel: TrustLevel;
  readonly inputs?: readonly ModelMessage[];
}

export interface Recovery<
  UnsentRequirements,
  NoticeRequirements,
> extends RecoveredTurn {
  readonly turnKind: FailedTurnKind;
  readonly resumeUnsent: (
    skipped: SkippedScheduledTask | undefined
  ) => Effect.Effect<"settled" | "unanswered", unknown, UnsentRequirements>;
  readonly failureNoticeText: (
    kind: FailureKind | undefined
  ) => Effect.Effect<string | undefined, unknown, NoticeRequirements>;
  readonly replyTo?: InboxEvent;
  readonly keepsDraftsOfToolCalls?: readonly string[];
}

export const ownerMessageRecovery = (burst: Burst) => ({
  turnKind: "reply" as const,
  resumeUnsent: () => Effect.succeed("unanswered" as const),
  failureNoticeText: (kind: FailureKind | undefined) =>
    Effect.succeed(failureNoticeText(kind)),
  session: mainConversation,
  trustLevel: trustLevelOfBurst(burst),
  inputs: burstInputs(burst),
  replyTo: newestEventOf(burst),
});

interface Settling<UnsentRequirements, NoticeRequirements> {
  readonly event: InboxEvent;
  readonly entries: readonly JournalEntry[];
  readonly state: DeliveryState;
  readonly recovery: Recovery<UnsentRequirements, NoticeRequirements>;
}

const skippedPointOf = (entries: readonly JournalEntry[]) => {
  const skipped = entries.find(
    (entry) => entry.record._tag === "ScheduledTaskSkipped"
  );
  return skipped?.record._tag === "ScheduledTaskSkipped"
    ? skipped.record
    : undefined;
};

const settleState = Effect.fnUntraced(function* settleState<
  UnsentRequirements,
  NoticeRequirements,
>({
  event,
  entries,
  state,
  recovery,
}: Settling<UnsentRequirements, NoticeRequirements>) {
  const inbox = yield* Inbox;

  switch (state._tag) {
    case "Unsent": {
      return yield* recovery.resumeUnsent(skippedPointOf(entries));
    }
    case "Sent":
    case "Silent": {
      yield* inbox.markDone([event]);
      return "settled" as const;
    }
    case "SendFailed": {
      yield* failOutsideModelTurn(
        event,
        recovery.turnKind,
        sendFailureOf(state)
      );
      return "settled" as const;
    }
    case "ReactionUnconfirmed": {
      const delivery = yield* sendReaction(event, state.reaction);
      yield* delivery._tag === "Failed"
        ? failOutsideModelTurn(
            event,
            recovery.turnKind,
            sendFailureOf(delivery)
          )
        : inbox.markDone([event]);
      return "settled" as const;
    }
    case "Unconfirmed": {
      yield* recordUnconfirmedSend(event);
      yield* failOutsideModelTurn(
        event,
        recovery.turnKind,
        sendFailureOf(unconfirmedSend)
      );
      return "settled" as const;
    }
    case "FailedNoticePending": {
      const noticeText = yield* recovery.failureNoticeText(state.failureKind);
      yield* noticeText === undefined
        ? inbox.markFailed([event])
        : sendFailureNotice({
            event,
            session: recovery.session,
            text: noticeText,
            replyTo: recovery.replyTo,
          });
      return "settled" as const;
    }
    case "FailedNoticeSent": {
      yield* recovery.session.rememberFailureNotice(event.eventId, state.text);
      yield* inbox.markFailed([event]);
      return "settled" as const;
    }
    case "SendFailureRecorded":
    case "FailedNoticeRefused": {
      yield* inbox.markFailed([event]);
      return "settled" as const;
    }
    case "FailedNoticeUnconfirmed": {
      yield* recordUnconfirmedSend(event);
      yield* inbox.markFailed([event]);
      return "settled" as const;
    }
    default: {
      return state satisfies never;
    }
  }
});

const settleDrafts = Effect.fnUntraced(function* settleDrafts(
  event: InboxEvent,
  state: DeliveryState,
  keptToolCallIds: readonly string[] | undefined
) {
  const pendingApprovals = yield* PendingApprovals;
  yield* state._tag === "Unconfirmed"
    ? pendingApprovals.openUnconfirmedDrafts(event.eventId)
    : pendingApprovals.dropDrafts(event.eventId, keptToolCallIds);
});

const sendMayBeStored: ReadonlySet<DeliveryState["_tag"]> = new Set([
  "Unconfirmed",
  "FailedNoticeUnconfirmed",
]);

const recordStoredAppSend = Effect.fnUntraced(function* recordStoredAppSend(
  event: InboxEvent,
  stored: TranscriptItem
) {
  const journal = yield* Journal;
  const pendingApprovals = yield* PendingApprovals;
  const { database } = yield* AgentStorage;
  const replySent = journal.append({
    _tag: "ReplySent",
    eventId: event.eventId,
    channelMessageId: stored.itemId,
  });
  if (stored._tag !== "BillyApprovals") {
    yield* replySent;
    return;
  }
  yield* database.transaction(() =>
    replySent.pipe(
      Effect.andThen(
        pendingApprovals.openDrafts({
          turnEventId: event.eventId,
          channel: appChannelName,
          approvalMessages: stored.approvals.map(({ pendingApprovalId }) => ({
            pendingApprovalId,
            channelMessageId: stored.itemId,
          })),
        })
      )
    )
  );
});

const deliveryWithStoredAppSend = Effect.fnUntraced(
  function* deliveryWithStoredAppSend(event: InboxEvent) {
    const journal = yield* Journal;
    const entries = yield* journal.readForEvent(event.eventId);
    const state = deliveryStateOfEntries(entries);
    if (!sendMayBeStored.has(state._tag)) {
      return { entries, state };
    }
    const transcript = yield* DisplayTranscript;
    const stored = yield* transcript.appSendOfTurn(event.eventId);
    if (Option.isNone(stored)) {
      return { entries, state };
    }
    yield* recordStoredAppSend(event, stored.value);
    const settled = yield* journal.readForEvent(event.eventId);
    return { entries: settled, state: deliveryStateOfEntries(settled) };
  }
);

export const settleFromJournal = Effect.fnUntraced(function* settleFromJournal<
  UnsentRequirements,
  NoticeRequirements,
>(
  event: InboxEvent,
  recovery: Recovery<UnsentRequirements, NoticeRequirements>
) {
  const { entries, state } = yield* deliveryWithStoredAppSend(event);

  yield* settleDrafts(event, state, recovery.keepsDraftsOfToolCalls);
  if (state._tag !== "Unsent") {
    yield* recordConversation(event, state, recovery);
  }
  return yield* settleState({ event, entries, state, recovery });
});
