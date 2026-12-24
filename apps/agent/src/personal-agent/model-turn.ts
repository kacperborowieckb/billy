import type { ModelMessage } from "ai";
import { Clock, Effect, Option } from "effect";

import { markDraftsFromFileText } from "../approval/file-text-approvals.ts";
import { dropDraftsOf } from "../approval/pending-approvals.ts";
import { turnStartGiven, turnTrustGiven } from "../approval/turn-trust.ts";
import { turnReviewOf } from "../auto-review/turn-review.ts";
import { sendScreenOfTurn } from "../background-job/current-screen.ts";
import { jobTrustOf } from "../background-job/job-trust.ts";
import { sendPageCards } from "../billy-page/send-page-cards.ts";
import { inTranscriptTurn } from "../display-transcript/display-transcript.ts";
import { McpConnections } from "../mcp/mcp-connections.ts";
import { makeValueSourceLog } from "../model-gateway/value-source-log.ts";
import { runHoldOf } from "../own-work/held-run.ts";
import { sendPairingButtons } from "../pairing/pairing-button.ts";
import { listedCallsOfSteps } from "../receipt/listed-calls.ts";
import type { TargetLabels } from "../receipt/receipt.ts";
import {
  everyChange,
  savedOutsideAndNotDone,
  receiptOf,
} from "../receipt/receipt.ts";
import { factsOfTurn } from "../run-tools/facts-of-run.ts";
import type { TurnMetricResult } from "../tracing/operator-metrics.ts";
import { Redactor } from "../tracing/redactor.ts";
import { tracedRequestOf } from "../tracing/traced-request.ts";
import { TurnTraces } from "../tracing/turn-trace.ts";
import { endRunOfTurn } from "../work-log/work-log-run.ts";
import { AgentStorage } from "./agent-storage.ts";
import {
  requestReconnectButtons,
  sendConnectButtons,
} from "./connect-buttons.ts";
import { staySilent } from "./delivery.ts";
import {
  deniedCallRecorder,
  knownMcpTargetsOf,
  untappedCallRecorder,
} from "./friction-metrics.ts";
import { keepFinishedSteps } from "./kept-steps.ts";
import { recordModelSteps } from "./model-step-metrics.ts";
import type { ModelTurn } from "./model-turn-kind.ts";
import {
  heldResult,
  sent,
  silentResult,
  superseded,
} from "./model-turn-result.ts";
import type { ModelTurnResult } from "./model-turn-result.ts";
import { generateWithOutcomeTools } from "./outcome-tools.ts";
import { startMayHoldPrivateText } from "./start-private-text.ts";
import { failAtStepLimit } from "./step-limit-failure.ts";
import type { FailureKind, OutcomeKind } from "./storage-values.ts";
import { keepStoredInputs } from "./stored-inputs.ts";
import { reacted, replied, silent, unanswered } from "./stored-turn.ts";
import type { TurnEnding } from "./stored-turn.ts";
import { withdrawApprovalsSupersededBy } from "./superseded-approvals.ts";
import { targetLabelsOfSteps } from "./target-labels.ts";
import { turnCommitOf } from "./turn-commit.ts";
import { approvalAskingOf, deliverTurnOutcome } from "./turn-delivery.ts";
import {
  modelTurnFailureOf,
  sendFailureOf,
  stepsNotKeptReason,
} from "./turn-failure.ts";
import type { TurnFailure } from "./turn-failure.ts";
import { recordTurnMetric } from "./turn-metric.ts";
import { preparationOf } from "./turn-preparation-of.ts";
import { TurnProgress } from "./turn-progress.ts";
import { responseMessagesOf, stepMessagesOfReply } from "./turn-record.ts";
import { recordSuperseded, restartCountForTurn } from "./turn-restart.ts";
import type { Restart } from "./turn-restart.ts";
import { showProposalsWithdrawnBy } from "./withdrawn-proposals.ts";

export const runModelTurn = <Failure, Requirements>({
  ownerId,
  behavior,
  session,
  kind: requestedKind,
}: ModelTurn<Failure, Requirements>) =>
  Effect.gen(function* runModelTurnEffect() {
    const { event, task } = requestedKind;
    const { eventId } = event;
    const kind = {
      ...requestedKind,
      tools: yield* session.offeredTools({
        eventId,
        task,
        tools: requestedKind.tools,
      }),
    };
    const { database } = yield* AgentStorage;
    const traces = yield* TurnTraces;
    const redactor = yield* Redactor;
    const progress = yield* TurnProgress;

    const startedAt = yield* Clock.currentTimeMillis;
    const restartsDone = yield* restartCountForTurn(event.eventId);
    const stepsUsed = yield* progress.usedStepCount(eventId);
    const preparation = yield* preparationOf(kind, behavior);
    yield* requestReconnectButtons(kind.task, eventId);
    const earlier = yield* progress.completedFor(eventId);
    const stepsLeft = behavior.maxToolSteps - stepsUsed;
    if (stepsLeft <= 0) {
      yield* withdrawApprovalsSupersededBy(eventId, kind.tools, earlier);
      yield* showProposalsWithdrawnBy(eventId);
      return yield* failAtStepLimit({
        ownerId,
        session,
        kind,
        earlier,
        behavior,
      });
    }
    const sessionRequest = yield* session.request({
      eventId,
      behavior,
      tools: kind.tools,
      instructions: kind.instructions ?? [],
      situation: [
        ...(restartsDone > 0 && kind.restartSection !== undefined
          ? [kind.restartSection]
          : []),
        ...preparation.situation,
      ],
      situationSources: preparation.situationSources,
      inputs: kind.inputs,
      earlier,
      trustLevel: kind.trustLevel,
    });
    const { system, ownerContext, turnContext, messages } = sessionRequest;
    const tracedRequest = yield* tracedRequestOf(
      { ...sessionRequest, task: kind.task, tools: kind.tools },
      redactor
    );
    const turn = { eventId, turnContext, inputs: kind.inputs };
    const trustSource = {
      ...kind,
      ...preparation,
      ...sessionRequest,
      ...turn,
      mayHoldPrivateText: startMayHoldPrivateText(preparation, sessionRequest),
    };
    const start = turnStartGiven(trustSource);
    const keptStart = yield* progress.keepTurnStart(eventId, start);
    const trust = turnTrustGiven(
      { ...trustSource, keptOwnTrustLevel: keptStart.ownTrustLevel },
      earlier
    );
    const commitTurn = turnCommitOf(session, turn, {
      trust,
      start: keptStart,
    });
    const finished = Effect.fnUntraced(function* finished(
      steps: readonly ModelMessage[],
      ending: TurnEnding
    ) {
      yield* commitTurn(steps, ending);
      yield* endRunOfTurn(
        kind.workLogRun,
        { ending, trust: jobTrustOf(trust) },
        behavior
      );
    });
    const callReview = yield* turnReviewOf(eventId, behavior);
    const valueSourceLog = makeValueSourceLog();
    const ranWithoutTap = yield* untappedCallRecorder(ownerId, eventId);
    const deniedCall = yield* deniedCallRecorder(
      ownerId,
      eventId,
      knownMcpTargetsOf(yield* McpConnections)
    );
    const decided = yield* generateWithOutcomeTools({
      eventId,
      earlierMessages: earlier,
      request: {
        task: kind.task,
        system,
        messages,
        stepLimit: stepsLeft,
        deadlineAtMillis: startedAt + behavior.turnTimeLimitMillis,
      },
      turnGate: {
        trust,
        ranWithoutTap,
        deniedCall,
        valueSourceLog,
        runWithoutOwnerWords: kind.runWithoutOwnerWords,
      },
      callReview,
      tools: kind.tools,
      defaultReaction: behavior.defaultReaction,
      stubReplyRetries: behavior.maxStubReplyRetries,
      approvalAsking: approvalAskingOf(behavior, kind.approvals),
      textReplyNeeded: kind.needsTextReply === true,
      hold: yield* runHoldOf(factsOfTurn[task].startedBy),
      handOver: kind.handOver,
    }).pipe(Effect.catchTag("RunHeld", () => Effect.succeed("held" as const)));
    if (decided === "held") {
      return heldResult;
    }
    yield* withdrawApprovalsSupersededBy(eventId, kind.tools, [
      ...earlier,
      ...responseMessagesOf(decided.outcome),
    ]);
    yield* showProposalsWithdrawnBy(eventId);
    yield* markDraftsFromFileText(trust, decided.drafts);
    const outsideChanges = yield* callReview.outsideChanges;
    const receiptOfSteps = (
      steps: readonly ModelMessage[],
      labels: TargetLabels
    ) =>
      receiptOf({
        tools: kind.tools,
        steps,
        labels,
        scope: callReview.stopsTurn()
          ? everyChange
          : savedOutsideAndNotDone(outsideChanges),
        maxItems: behavior.maxReceiptItems,
      });
    const { outcome } = decided;
    yield* recordModelSteps({
      ownerId,
      kind,
      stepsUsed,
      system,
      ownerContext,
      outcome,
    });
    const modelLatencyMillis = (yield* Clock.currentTimeMillis) - startedAt;
    const traceInput = {
      request: tracedRequest.pointer,
      outcome,
      tools: kind.tools,
      modelLatencyMillis,
      redactor,
      outcomeKind: decided.kind,
      reaction: decided.reaction,
      refusedOutcomeTools: decided.refusedOutcomeTools,
      rejectedStubReplies: decided.rejectedStubReplies,
      startReason: Option.getOrUndefined(start.startReason),
      trustLevelChange: Option.getOrUndefined(trust.change()),
      reviews: callReview.records(),
      valueSourceLog,
    };
    const recordTrace = (delivered: boolean) =>
      traces.recordModelTurn({
        trace: kind.traceOf({ ...traceInput, delivered }),
        requestParts: tracedRequest.parts,
      });
    const recordMetric = (
      result: TurnMetricResult,
      details: {
        readonly outcomeKind?: OutcomeKind;
        readonly failureKind?: FailureKind;
        readonly restartCount?: number;
      } = {}
    ) =>
      recordTurnMetric({
        ownerId,
        eventId,
        outcome,
        result,
        startedAt,
        restartCount: restartsDone,
        ...details,
      });
    const restart =
      kind.restartBeforeDelivery === undefined
        ? Option.none<Restart>()
        : yield* kind.restartBeforeDelivery(restartsDone);
    if (Option.isSome(restart)) {
      const { coveredEventIds, newEventIds } = restart.value;
      yield* recordSuperseded(
        restart.value,
        {
          trace: kind.traceOf({
            ...traceInput,
            delivered: false,
            restart: { coveredEventIds, newEventIds },
          }),
          requestParts: tracedRequest.parts,
        },
        eventId
      );
      yield* recordMetric("superseded", {
        restartCount: restart.value.restartCount,
      });
      return superseded;
    }
    yield* recordTrace(true);

    const keptSteps = (turnMessages: readonly ModelMessage[]) =>
      keepFinishedSteps({
        eventId,
        earlier,
        turnMessages,
        receiptOf: receiptOfSteps,
        tools: kind.tools,
      });
    const endFailed = Effect.fnUntraced(function* endFailed(
      failure: TurnFailure,
      steps: Option.Option<readonly ModelMessage[]>
    ) {
      yield* dropDraftsOf(eventId);
      const committed = Option.isSome(steps)
        ? steps.value
        : yield* progress.completedFor(eventId);
      yield* progress.keepReceipt(
        eventId,
        receiptOfSteps(
          committed,
          yield* targetLabelsOfSteps(kind.tools, eventId, committed)
        ),
        listedCallsOfSteps(kind.tools, committed)
      );
      yield* keepStoredInputs(kind.tools, eventId, committed);
      yield* finished(committed, unanswered);
      yield* recordMetric("model_failed", { failureKind: failure.kind });
      return { _tag: "Failed", failure } satisfies ModelTurnResult;
    });
    if (outcome._tag === "ModelFailed") {
      return yield* endFailed(
        modelTurnFailureOf(outcome.error, redactor),
        yield* keptSteps(responseMessagesOf(outcome))
      );
    }
    const stepsNotKept: TurnFailure = {
      kind: "steps_not_kept",
      reason: stepsNotKeptReason,
      modelId: outcome.reply.modelId,
    };
    if (decided.kind === "silent") {
      const stayedSilent = yield* database.transaction(() =>
        keptSteps(responseMessagesOf(outcome)).pipe(
          Effect.flatMap((steps) =>
            Option.isNone(steps)
              ? Effect.succeed(false)
              : finished(steps.value, silent).pipe(
                  Effect.andThen(staySilent(event)),
                  Effect.as(true)
                )
          )
        )
      );
      if (!stayedSilent) {
        return yield* endFailed(stepsNotKept, Option.none());
      }
      yield* recordMetric("silent", { outcomeKind: "silent" });
      return silentResult;
    }
    const outcomeKind = decided.reaction === undefined ? "reply" : "reaction";
    const kept = yield* keptSteps(
      outcomeKind === "reply"
        ? stepMessagesOfReply(outcome)
        : responseMessagesOf(outcome)
    );
    if (Option.isNone(kept)) {
      return yield* endFailed(stepsNotKept, Option.none());
    }
    const steps = kept.value;
    const text = preparation.lateText(
      callReview.shownText(redactor.redact(outcome.reply.text))
    );
    const replyTo = kind.replyTo ?? event;
    const codeDrafts =
      kind.codeDrafts === undefined ? [] : yield* kind.codeDrafts;
    const delivery = yield* deliverTurnOutcome({
      event,
      text,
      drafts: [...decided.drafts, ...codeDrafts],
      reaction: decided.reaction,
      replyTo,
    });
    yield* sendConnectButtons(event, replyTo, delivery._tag);
    yield* sendPairingButtons(event, replyTo, delivery._tag);
    yield* sendScreenOfTurn(event, replyTo, delivery._tag).pipe(
      inTranscriptTurn(event.eventId)
    );
    yield* sendPageCards(event, replyTo, delivery._tag).pipe(
      inTranscriptTurn(event.eventId)
    );
    if (delivery._tag === "Failed") {
      yield* finished(steps, unanswered);
      if (kind.tracesSendFailure === true) {
        yield* recordTrace(false);
      }
      const failure = {
        ...sendFailureOf(delivery),
        modelId: outcome.reply.modelId,
      };
      yield* recordMetric("send_failed", {
        outcomeKind,
        failureKind: failure.kind,
      });
      return { _tag: "SendFailed", failure } satisfies ModelTurnResult;
    }
    yield* finished(steps, outcomeKind === "reply" ? replied(text) : reacted);
    yield* recordMetric(outcomeKind === "reply" ? "replied" : "reacted", {
      outcomeKind,
    });
    return sent;
  }).pipe(Effect.scoped);
