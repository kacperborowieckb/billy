import { Effect, Option } from "effect";

import { Grants } from "../approval/grants.ts";
import { Outbox } from "../approval/outbox.ts";
import { BackgroundJobs } from "../background-job/background-jobs.ts";
import { Channels } from "../channels/channels.ts";
import {
  grantIdOfOfferId,
  isSettledOffer,
  jobIdOfKeepGoingOfferId,
  jobIdOfOfferId,
  sendIdOfOfferId,
} from "../channels/undo-offer.ts";
import type { UndoOffer } from "../channels/undo-offer.ts";
import {
  ChangeUndos,
  sequenceOfReceiptItemId,
} from "../receipt/change-undos.ts";
import { isSettledSendState } from "../receipt/queued-send-line.ts";
import { UndoMessages } from "../receipt/undo-messages.ts";
import { editedWithRetry } from "./approval-message-edit.ts";

const isRevoked = Effect.fnUntraced(function* isRevoked(grantId: string) {
  const live = yield* (yield* Grants).listLive;
  return live.every((grant) => grant.grantId !== grantId);
});

const isUndone = Effect.fnUntraced(function* isUndone(offerId: string) {
  const sequence = sequenceOfReceiptItemId(offerId);
  if (Option.isNone(sequence)) {
    return false;
  }
  const recorded = yield* (yield* ChangeUndos).find(sequence.value);
  return Option.isSome(recorded) && recorded.value.undone;
});

export const shownOfferOf = Effect.fnUntraced(function* shownOfferOf(
  offer: UndoOffer
) {
  const sendId = sendIdOfOfferId(offer.receiptItemId);
  if (Option.isSome(sendId)) {
    const send = yield* (yield* Outbox).find(sendId.value);
    return Option.isSome(send) && isSettledSendState(send.value.state)
      ? { ...offer, sendSettledAs: send.value.state }
      : offer;
  }
  const jobId = jobIdOfOfferId(offer.receiptItemId);
  if (Option.isSome(jobId)) {
    const running = yield* (yield* BackgroundJobs).isRunning(jobId.value);
    return running ? offer : { ...offer, jobEnded: true as const };
  }
  const keepGoingJobId = jobIdOfKeepGoingOfferId(offer.receiptItemId);
  if (Option.isSome(keepGoingJobId)) {
    const job = yield* (yield* BackgroundJobs).byId(keepGoingJobId.value);
    const asks = Option.exists(
      job,
      ({ status, allowance }) =>
        status === "running" && allowance.asksToKeepGoing
    );
    return asks ? offer : { ...offer, keepGoingAnswered: true as const };
  }
  const grantId = grantIdOfOfferId(offer.receiptItemId);
  const settled = Option.isSome(grantId)
    ? yield* isRevoked(grantId.value)
    : yield* isUndone(offer.receiptItemId);
  return settled ? { ...offer, undone: true as const } : offer;
});

export const showSettled = Effect.fnUntraced(function* showSettled(
  receiptItemId: string
) {
  const channels = yield* Channels;
  const messages = yield* (yield* UndoMessages).offering(receiptItemId);
  for (const message of messages) {
    const offers = yield* Effect.forEach(message.offers, shownOfferOf);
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

export const showWhenSettled = Effect.fnUntraced(function* showWhenSettled(
  receiptItemId: string
) {
  const settled = yield* shownOfferOf({ receiptItemId, lines: [] });
  if (isSettledOffer(settled)) {
    yield* showSettled(receiptItemId);
  }
});
