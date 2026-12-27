import { DateTime, Effect, Option } from "effect";

import { jobStatesSection } from "../background-job/job-states-section.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { askedPageSection } from "../billy-page/page-asked-about.ts";
import { Channel } from "../channels/channel.ts";
import { fileNoticesOf, withFileNotices } from "../file/file-notices.ts";
import { repliedCardSection } from "../form-send/replied-form-cards.ts";
import { noTools } from "../model-gateway/agent-tool.ts";
import type { AgentTools } from "../model-gateway/agent-tool.ts";
import { ensureNightReviewScheduleWithoutFailing } from "../night-review/night-review-schedule.ts";
import { ownWorkSection } from "../own-work/own-work-section.ts";
import { ownWorkState } from "../own-work/own-work-state.ts";
import type { OwnerId } from "../owner-id.ts";
import {
  connectPhoneInstructionsFor,
  withoutConnectPhoneUnlessShown,
} from "../pairing/connect-phone-tool.ts";
import { ProactiveMessages } from "../proactive/proactive-messages.ts";
import type { RecordedOutcome } from "../proactive/proactive-outcomes.ts";
import { ensureQuietLookSchedulesWithoutFailing } from "../quiet-look/quiet-look-schedule.ts";
import { runFacts } from "../run-tools/run-facts.ts";
import { toolsOfRun } from "../run-tools/tools-of-run.ts";
import { Schedules } from "../schedule/schedules.ts";
import { checkWokenTriggers } from "../trigger/trigger-checks.ts";
import { whileAcknowledging } from "./acknowledge.ts";
import { AgentStorage } from "./agent-storage.ts";
import { agentToolServices } from "./agent-tool-services.ts";
import { handleApprovalAnswered } from "./approval-answer.ts";
import { burstWaitOf } from "./burst-wait.ts";
import {
  burstInputs,
  linkBurst,
  newestEventOf,
  pendingBursts,
  settleBurst,
  ownerWordsOfBurst,
  trustLevelOfBurst,
  turnEventOf,
} from "./burst.ts";
import type { Burst } from "./burst.ts";
import { inChannel } from "./channel-of-event.ts";
import { compactWhenOverLimit } from "./compaction.ts";
import type { CompactionResult } from "./compaction.ts";
import { connectedProactivePreparation } from "./connected-proactive-section.ts";
import { fail, failWithNotice } from "./delivery.ts";
import { handleFiredSchedule } from "./fired-schedule.ts";
import { handleFiredTrigger } from "./fired-trigger.ts";
import { Inbox } from "./inbox.ts";
import { mainConversationInstructions } from "./main-conversation-instructions.ts";
import { matchedWatchSection } from "./matched-watch-section.ts";
import type { ModelTurnResult } from "./model-turn-result.ts";
import { runModelTurn } from "./model-turn.ts";
import { openApprovalsSection } from "./open-approvals-section.ts";
import {
  recordOutcomeMetric,
  recordOutcomeOfConnectedTurn,
  recordOutcomesOfFinishedTurns,
} from "./outcome-records.ts";
import { followOwnWorkChange } from "./own-work-control.ts";
import {
  reachedCostLimit,
  refuseReplyAtCostLimit,
} from "./owner-cost-limit-gate.ts";
import { warnWhenCloseToCostLimit } from "./owner-cost-limit-warning.ts";
import { readBurstFiles, recordBurstTextReads } from "./read-burst-files.ts";
import { TurnProgress } from "./turn-progress.ts";
import { traceOf } from "./turn-record.ts";
import { ownerMessageRecovery, settleFromJournal } from "./turn-recovery.ts";
import { restartOf, restartSection } from "./turn-restart.ts";
import { mainConversation } from "./turn-session.ts";
import { repliedToIdsOf, undoItemsSection } from "./undo-items-section.ts";
import { handleUndoPressed } from "./undo-press.ts";
import { sendDueWatchNoticesWithoutFailing } from "./watch-notices.ts";

interface TurnSettings {
  readonly behavior: BehaviorConfig;
  readonly tools: AgentTools;
  readonly shapeOwnerTools: (tools: AgentTools) => AgentTools;
}

const settleSilentBurst = Effect.fnUntraced(function* settleSilentBurst(
  burst: Burst
) {
  const { database } = yield* AgentStorage;
  const inbox = yield* Inbox;
  const proactiveMessages = yield* ProactiveMessages;
  return yield* database.transaction(() =>
    Effect.gen(function* settleSilentBurstEffect() {
      const recorded: RecordedOutcome[] = [];
      yield* inbox.markDone(burst);
      for (const event of burst) {
        const outcome = yield* proactiveMessages.recordOutcomeOfConnectedTurn(
          event.eventId
        );
        if (Option.isSome(outcome)) {
          recorded.push(outcome.value);
        }
      }
      return recorded;
    })
  );
});

const settleAnswer = Effect.fnUntraced(function* settleAnswer(
  ownerId: OwnerId,
  burst: Burst,
  result: ModelTurnResult
) {
  const inbox = yield* Inbox;
  const event = turnEventOf(burst);
  switch (result._tag) {
    case "Sent": {
      yield* inbox.markDone([event]);
      break;
    }
    case "Silent": {
      const recorded = yield* settleSilentBurst(burst);
      for (const outcome of recorded) {
        yield* recordOutcomeMetric(ownerId, outcome);
      }
      break;
    }
    case "Failed": {
      yield* failWithNotice({
        event,
        session: mainConversation,
        turnKind: "reply",
        failure: result.failure,
        replyTo: newestEventOf(burst),
      });
      break;
    }
    case "SendFailed": {
      yield* fail(event, "reply", result.failure);
      break;
    }
    case "Superseded":
    case "Held": {
      break;
    }
    default: {
      return result satisfies never;
    }
  }
});

const answer = (
  ownerId: OwnerId,
  { behavior, tools, shapeOwnerTools }: TurnSettings,
  burst: Burst
) => {
  const event = turnEventOf(burst);
  const replyTo = newestEventOf(burst);
  return Effect.gen(function* answerEffect() {
    const toolServices = yield* agentToolServices;
    const channel = yield* Channel;
    const preparation = yield* connectedProactivePreparation(behavior, burst);
    const openApprovals = yield* openApprovalsSection;
    const repliedCards = yield* repliedCardSection(burst);
    const undoItems = yield* undoItemsSection(behavior, repliedToIdsOf(burst));
    const askedPage = yield* askedPageSection(burst);
    const jobStates = yield* jobStatesSection(behavior, burst);
    const ownWork = yield* ownWorkSection(behavior);
    const fileNotices = fileNoticesOf(burst);
    const ownerTools = withoutConnectPhoneUnlessShown(
      toolsOfRun({
        facts: runFacts.ownerMessage,
        eventId: turnEventOf(burst).eventId,
        services: { ...toolServices, behavior },
        burst: Option.some(burst),
        answeredBurst: Option.some(burst),
      }),
      channel.showsOwnerProofLinks
    );

    yield* linkBurst(burst);
    yield* recordBurstTextReads(burst);
    const matchedWatches = yield* matchedWatchSection(behavior, burst);
    const result = yield* runModelTurn({
      ownerId,
      behavior,
      session: mainConversation,
      kind: {
        task: "reply",
        event,
        replyTo,
        inputs: burstInputs(burst),
        instructions: [
          ...mainConversationInstructions(channel.reactionChoices),
          ...connectPhoneInstructionsFor(channel.showsOwnerProofLinks),
        ],
        tools: shapeOwnerTools({ ...tools, ...ownerTools }),
        trustLevel: trustLevelOfBurst(burst),
        ownerWords: ownerWordsOfBurst(burst),
        approvals: { _tag: "AskOwner" },
        needsTextReply: fileNotices.length > 0,
        prepare: Effect.succeed({
          ...preparation,
          lateText: (text: string) =>
            withFileNotices(preparation.lateText(text), fileNotices),
          listsFileTextPendingApproval:
            openApprovals.listsFileTextPendingApproval,
          listsUntrustedPendingApproval:
            openApprovals.listsUntrustedPendingApproval,
          carriedSituation: openApprovals.carriedSituation,
          situation: [
            ...openApprovals.situation,
            ...repliedCards,
            ...ownWork,
            ...undoItems,
            ...askedPage,
            ...jobStates,
            ...matchedWatches,
            ...preparation.situation,
          ],
        }),
        traceOf: (model) => traceOf({ event, ...model }),
        restartSection,
        restartBeforeDelivery: (restartsDone) =>
          restartOf(burst, behavior, restartsDone),
      },
    });
    yield* settleAnswer(ownerId, burst, result);
    if (result._tag === "Sent") {
      yield* warnWhenCloseToCostLimit({
        ownerId,
        behavior,
        turnEventId: event.eventId,
        replyTo,
      });
    }
    return result;
  }).pipe(
    whileAcknowledging(replyTo.conversationId, behavior.typingRepeatMillis)
  );
};

const answerBurstInItsChannel = Effect.fnUntraced(
  function* answerBurstInItsChannel(
    ownerId: OwnerId,
    settings: TurnSettings,
    burst: Burst
  ) {
    const outcome = yield* settleFromJournal(
      turnEventOf(burst),
      ownerMessageRecovery(burst)
    );
    if (outcome === "unanswered") {
      const read = yield* readBurstFiles(burst, settings.behavior).pipe(
        whileAcknowledging(
          newestEventOf(burst).conversationId,
          settings.behavior.typingRepeatMillis
        )
      );
      const progress = yield* TurnProgress;
      const started =
        (yield* progress.usedStepCount(turnEventOf(burst).eventId)) > 0;
      const reached = started
        ? undefined
        : yield* reachedCostLimit(settings.behavior);
      if (reached === undefined) {
        if ((yield* answer(ownerId, settings, read))._tag === "Superseded") {
          return;
        }
      } else {
        yield* refuseReplyAtCostLimit({
          ownerId,
          burst: read,
          status: reached,
        });
      }
    }
    yield* settleBurst(burst);
    for (const event of burst) {
      yield* recordOutcomeOfConnectedTurn(ownerId, event.eventId);
    }
  }
);

const answerBurst = (ownerId: OwnerId, settings: TurnSettings, burst: Burst) =>
  answerBurstInItsChannel(ownerId, settings, burst).pipe(
    inChannel(turnEventOf(burst).channel)
  );

export const unshapedTools = (tools: AgentTools) => tools;

interface TurnOptions {
  readonly tools?: AgentTools;
  readonly shapeOwnerTools?: TurnSettings["shapeOwnerTools"];
  readonly acknowledgedPresses?: Set<string>;
}

export const takeTurn = (
  ownerId: OwnerId,
  behavior: BehaviorConfig,
  {
    tools = noTools,
    shapeOwnerTools = unshapedTools,
    acknowledgedPresses,
  }: TurnOptions = {}
) =>
  Effect.gen(function* takeTurnEffect() {
    const inbox = yield* Inbox;
    const schedules = yield* Schedules;
    const startedAt = yield* DateTime.now;
    const wait = burstWaitOf(behavior);
    yield* recordOutcomesOfFinishedTurns(ownerId);
    const { mode: modeAtStart } = yield* ownWorkState;
    const dueChannels = yield* inbox.dueBurstChannels(wait);
    const newBurstIsDue = dueChannels.length > 0;
    const events = yield* inbox.pending;
    for (const event of events) {
      if (event._tag === "UndoPressed") {
        yield* handleUndoPressed({ behavior, tools }, event).pipe(
          inChannel(event.channel)
        );
      }
      if (event._tag === "ApprovalAnswered") {
        yield* handleApprovalAnswered(
          ownerId,
          {
            behavior,
            tools,
            ...(acknowledgedPresses === undefined
              ? {}
              : { acknowledgedPresses }),
          },
          event
        ).pipe(inChannel(event.channel));
      }
    }
    const stillPending = new Set(
      (yield* inbox.pending).map((event) => event.eventId)
    );
    const ownerMessages = events
      .filter((event) => event._tag === "OwnerMessage")
      .filter((event) => stillPending.has(event.eventId));
    const bursts = yield* pendingBursts(ownerMessages, dueChannels);
    const inBursts = new Set(bursts.flat().map((event) => event.eventId));
    const waiting = new Set(
      (yield* inbox.pending).map((event) => event.eventId)
    );
    for (const event of ownerMessages) {
      if (!inBursts.has(event.eventId) && !waiting.has(event.eventId)) {
        yield* recordOutcomeOfConnectedTurn(ownerId, event.eventId);
      }
    }
    const anotherBurstWaits = ownerMessages.some(
      (event) => !inBursts.has(event.eventId) && waiting.has(event.eventId)
    );
    for (const burst of bursts) {
      yield* answerBurst(ownerId, { behavior, tools, shapeOwnerTools }, burst);
    }
    if ((yield* ownWorkState).mode !== modeAtStart) {
      yield* followOwnWorkChange;
    }
    for (const event of events) {
      if (event._tag === "ScheduleFired" && stillPending.has(event.eventId)) {
        yield* handleFiredSchedule(ownerId, behavior, event);
      }
    }
    yield* checkWokenTriggers(behavior);
    yield* sendDueWatchNoticesWithoutFailing(behavior);
    for (const event of yield* inbox.pending) {
      if (event._tag === "TriggerFired") {
        yield* handleFiredTrigger(ownerId, behavior, event);
      }
    }
    yield* ensureNightReviewScheduleWithoutFailing(behavior);
    yield* ensureQuietLookSchedulesWithoutFailing(behavior);
    yield* schedules.rearmWithoutFailing;
    const untaken =
      !newBurstIsDue ||
      anotherBurstWaits ||
      (yield* inbox.burstGrewSince(startedAt));
    if (untaken && (yield* inbox.burstIsDue(wait))) {
      return { nextBurstIsDue: true };
    }
    if ((yield* reachedCostLimit(behavior)) !== undefined) {
      return { nextBurstIsDue: false };
    }
    const compaction = yield* compactWhenOverLimit(ownerId, behavior).pipe(
      Effect.catch((error) =>
        Effect.logError("Compaction did not run", error).pipe(
          Effect.as<CompactionResult>("StorageFailed")
        )
      )
    );
    return { nextBurstIsDue: compaction === "StoppedByBurst" };
  });
