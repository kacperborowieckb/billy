import { Effect, Option } from "effect";

import { Grants } from "../approval/grants.ts";
import { Outbox } from "../approval/outbox.ts";
import type { OutboxSend } from "../approval/outbox.ts";
import { BackgroundJobs } from "../background-job/background-jobs.ts";
import { Channels } from "../channels/channels.ts";
import {
  goalPlanIdOfStopOfferId,
  grantIdOfOfferId,
  helpIdOfAddEventOfferId,
  helpIdOfNoOfferId,
  helpIdOfNotNowOfferId,
  helpIdOfShowOfferId,
  helpIdOfStartWatchOfferId,
  helpIdOfWatchDetailsOfferId,
  helpIdOfYesOfferId,
  isSettledOffer,
  ownWorkModeOfOfferId,
  jobIdOfKeepGoingOfferId,
  jobIdOfOfferId,
  jobIdOfShowOfferId,
  questionIdOfKeepGoalOfferId,
  questionIdOfReachedOfferId,
  sendIdOfOfferId,
  triggerIdOfAcknowledgeOfferId,
  triggerIdOfFixOfferId,
  triggerIdOfKeepWatchingOfferId,
  triggerIdOfStopOfferId,
} from "../channels/undo-offer.ts";
import type { ShownUndoOffer, UndoOffer } from "../channels/undo-offer.ts";
import { GoalPlans } from "../goal-plan/goal-plans.ts";
import { proposedTriggerOf } from "../goal-watch/open-suggestion.ts";
import { ownWorkState } from "../own-work/own-work-state.ts";
import { GoalHelps } from "../quiet-look/goal-helps.ts";
import {
  ChangeUndos,
  sequenceOfReceiptItemId,
} from "../receipt/change-undos.ts";
import { isSettledSendState } from "../receipt/queued-send-line.ts";
import { UndoMessages } from "../receipt/undo-messages.ts";
import type { TriggerPauseReason } from "../trigger/trigger-values.ts";
import { Triggers } from "../trigger/triggers.ts";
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

const watchOf = (triggerId: string) =>
  Triggers.pipe(Effect.flatMap((triggers) => triggers.byId(triggerId)));

const watchStateOf = (triggerId: string) =>
  watchOf(triggerId).pipe(Effect.map(Option.map(({ state }) => state)));

const shownFailureOffer = (
  offer: UndoOffer,
  triggerId: string,
  reason: TriggerPauseReason
) =>
  watchOf(triggerId).pipe(
    Effect.map((trigger) =>
      Option.exists(trigger, ({ pausedFor }) => pausedFor === reason)
        ? offer
        : { ...offer, watchFailureAnswered: true as const }
    )
  );

const undoOfSentSend = (send: OutboxSend) =>
  send.state === "sent"
    ? ChangeUndos.pipe(
        Effect.flatMap((undos) => undos.ofCall(send.eventId, send.toolCallId))
      )
    : Effect.succeedNone;

const shownSendOfferOf = Effect.fnUntraced(function* shownSendOfferOf(
  offer: UndoOffer,
  sendId: number
): Effect.fn.Return<ShownUndoOffer, never, Outbox | ChangeUndos> {
  const send = yield* (yield* Outbox).find(sendId);
  if (Option.isNone(send) || !isSettledSendState(send.value.state)) {
    return offer;
  }
  const settled = { ...offer, sendSettledAs: send.value.state };
  const undo = yield* undoOfSentSend(send.value);
  if (Option.isNone(undo)) {
    return settled;
  }
  return undo.value.undone
    ? { ...settled, undone: true as const }
    : { ...settled, undoAfterSend: true as const };
});

const isGoalAnswered = Effect.fnUntraced(function* isGoalAnswered(
  offerId: string
) {
  const plans = yield* GoalPlans;
  const goalPlanId = goalPlanIdOfStopOfferId(offerId);
  if (Option.isSome(goalPlanId)) {
    const plan = yield* plans.byId(goalPlanId.value);
    return Option.some(!Option.exists(plan, ({ state }) => state !== "ended"));
  }
  const questionId = Option.orElse(questionIdOfReachedOfferId(offerId), () =>
    questionIdOfKeepGoalOfferId(offerId)
  );
  return Option.isSome(questionId)
    ? Option.some(
        Option.isNone(yield* plans.questions.stillOpen(questionId.value))
      )
    : Option.none<boolean>();
});

const helpIdOfferedBy = (offerId: string) =>
  Option.firstSomeOf([
    helpIdOfShowOfferId(offerId),
    helpIdOfAddEventOfferId(offerId),
    helpIdOfYesOfferId(offerId),
    helpIdOfNotNowOfferId(offerId),
    helpIdOfNoOfferId(offerId),
    helpIdOfStartWatchOfferId(offerId),
    helpIdOfWatchDetailsOfferId(offerId),
  ]);

const isHelpAnswered = Effect.fnUntraced(function* isHelpAnswered(
  helpId: string
) {
  const help = yield* (yield* GoalHelps).byId(helpId);
  if (Option.isNone(help) || help.value.answer !== undefined) {
    return true;
  }
  return (
    help.value.kind === "watch" &&
    Option.isNone(yield* proposedTriggerOf(help.value))
  );
});

const shownOfferOfRecord = Effect.fnUntraced(function* shownOfferOfRecord(
  offer: UndoOffer
) {
  const sendId = sendIdOfOfferId(offer.receiptItemId);
  if (Option.isSome(sendId)) {
    return yield* shownSendOfferOf(offer, sendId.value);
  }
  const jobId = Option.orElse(jobIdOfOfferId(offer.receiptItemId), () =>
    jobIdOfShowOfferId(offer.receiptItemId)
  );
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
  const stoppedTriggerId = triggerIdOfStopOfferId(offer.receiptItemId);
  if (Option.isSome(stoppedTriggerId)) {
    const state = yield* watchStateOf(stoppedTriggerId.value);
    return Option.isSome(state) && state.value !== "stopped"
      ? offer
      : { ...offer, watchStopped: true as const };
  }
  const keptTriggerId = triggerIdOfKeepWatchingOfferId(offer.receiptItemId);
  if (Option.isSome(keptTriggerId)) {
    const state = yield* watchStateOf(keptTriggerId.value);
    return Option.isSome(state) && state.value === "ended"
      ? offer
      : { ...offer, keepWatchingAnswered: true as const };
  }
  const fixedTriggerId = triggerIdOfFixOfferId(offer.receiptItemId);
  if (Option.isSome(fixedTriggerId)) {
    return yield* shownFailureOffer(
      offer,
      fixedTriggerId.value,
      "broken_check"
    );
  }
  const acknowledgedTriggerId = triggerIdOfAcknowledgeOfferId(
    offer.receiptItemId
  );
  if (Option.isSome(acknowledgedTriggerId)) {
    return yield* shownFailureOffer(
      offer,
      acknowledgedTriggerId.value,
      "tracker_deleted"
    );
  }
  const helpId = helpIdOfferedBy(offer.receiptItemId);
  if (Option.isSome(helpId)) {
    return (yield* isHelpAnswered(helpId.value))
      ? { ...offer, goalAnswered: true as const }
      : offer;
  }
  const goalAnswered = yield* isGoalAnswered(offer.receiptItemId);
  if (Option.isSome(goalAnswered)) {
    return goalAnswered.value
      ? { ...offer, goalAnswered: true as const }
      : offer;
  }
  const grantId = grantIdOfOfferId(offer.receiptItemId);
  const settled = Option.isSome(grantId)
    ? yield* isRevoked(grantId.value)
    : yield* isUndone(offer.receiptItemId);
  return settled ? { ...offer, undone: true as const } : offer;
});

export const shownOfferOf = Effect.fnUntraced(function* shownOfferOf(
  offer: UndoOffer
) {
  const ownWorkMode = ownWorkModeOfOfferId(offer.receiptItemId);
  if (Option.isNone(ownWorkMode)) {
    return yield* shownOfferOfRecord(offer);
  }
  const { mode } = yield* ownWorkState;
  return mode === ownWorkMode.value
    ? { ...offer, ownWorkAnswered: true as const }
    : offer;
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
