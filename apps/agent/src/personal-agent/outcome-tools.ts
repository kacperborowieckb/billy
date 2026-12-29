import type { ModelMessage } from "ai";
import { Effect, Option } from "effect";

import { PendingApprovals } from "../approval/pending-approvals.ts";
import { reviewStoppedReason } from "../approval/tool-gate.ts";
import { handedOverOutput } from "../background-job/hand-over-tool.ts";
import { startBackgroundJobToolName } from "../background-job/start-background-job-tool-name.ts";
import { Channel } from "../channels/channel.ts";
import type { AgentTools } from "../model-gateway/agent-tool.ts";
import { inProcessToolHost } from "../model-gateway/in-process-tool-host.ts";
import { ModelGateway } from "../model-gateway/model-gateway.ts";
import type { ModelRequest } from "../model-gateway/model-gateway.ts";
import type {
  ApprovalRequestedCall,
  ModelStep,
  PendingToolCall,
} from "../model-gateway/model-step.ts";
import type { CallReview, TurnGate } from "../model-gateway/tool-approval.ts";
import { ToolPlacement } from "../model-gateway/tool-host.ts";
import type { RunHold } from "../own-work/held-run.ts";
import { ownerAskingOf } from "./approval-step.ts";
import type { ApprovalAsking } from "./approval-step.ts";
import { withoutCodeStatuses } from "./code-status-text.ts";
import {
  failedModelCall,
  reachedStepLimit,
  repliedWith,
  unusableReply,
} from "./decided-outcome.ts";
import type { OutcomeRecords } from "./decided-outcome.ts";
import {
  missesNeededText,
  noTextForNeededReplyReason,
} from "./needed-text-reply.ts";
import { withTextOfOffer } from "./offer-text.ts";
import {
  endWithoutCallOf,
  outcomeWhileApprovalWaitsMessage,
  refusalOfOutcomeTool,
  unknownOutcomeToolMessage,
} from "./outcome-refusal.ts";
import type { EndWithoutCall, OutcomeToolCall } from "./outcome-refusal.ts";
import { withWrittenOutcomeCalled } from "./outcome-written-as-text.ts";
import {
  reactionAcceptedOutput,
  reactionFor,
  requestedEmojiOf,
} from "./react-tool.ts";
import { silenceAcceptedOutput } from "./stay-silent-tool.ts";
import {
  approvalResultOf,
  closeLastStep,
  sameOutputFor,
} from "./step-closing.ts";
import type { OutcomeKind } from "./storage-values.ts";
import {
  holdsOnlyStubs,
  stubOnlyReplyReason,
  withoutReplyText,
} from "./stub-reply.ts";
import type { ReactionOutcome } from "./turn-record.ts";

export type HandOver = Effect.Effect<Option.Option<string>>;

const noHandOver: HandOver = Effect.succeed(
  Option.some(unknownOutcomeToolMessage)
);

interface OutcomeGeneration {
  readonly eventId: string;
  readonly earlierMessages: readonly ModelMessage[];
  readonly request: Omit<ModelRequest, "eventId" | "toolHost">;
  readonly turnGate: Pick<
    TurnGate,
    | "trust"
    | "ranWithoutTap"
    | "deniedCall"
    | "valueSourceLog"
    | "runWithoutOwnerWords"
  >;
  readonly callReview: CallReview;
  readonly tools: AgentTools;
  readonly defaultReaction: string;
  readonly stubReplyRetries: number;
  readonly approvalAsking: ApprovalAsking;
  readonly textReplyNeeded: boolean;
  readonly hold: RunHold;
  readonly handOver: HandOver | undefined;
}

const handsOver = (calls: readonly PendingToolCall[]) =>
  calls.some(({ name }) => name === startBackgroundJobToolName);

const silentOutputOf = (calls: readonly PendingToolCall[]) =>
  handsOver(calls) ? handedOverOutput : silenceAcceptedOutput;

const rejectionOf = (text: string, end: EndWithoutCall) => {
  if (holdsOnlyStubs(text)) {
    return stubOnlyReplyReason;
  }
  return end === "text_needed" ? noTextForNeededReplyReason : undefined;
};

const refusalOfCalls = Effect.fnUntraced(function* refusalOfCalls(
  calls: readonly PendingToolCall[],
  run: Omit<OutcomeToolCall, "name">,
  handOver: HandOver
) {
  for (const { name } of calls) {
    const refusal = yield* refusalOfOutcomeTool({ ...run, name });
    if (refusal !== undefined) {
      return refusal;
    }
  }
  return handsOver(calls) ? Option.getOrUndefined(yield* handOver) : undefined;
});

export const generateWithOutcomeTools = Effect.fnUntraced(
  function* generateWithOutcomeTools({
    eventId,
    earlierMessages,
    request,
    turnGate,
    callReview,
    tools,
    defaultReaction,
    stubReplyRetries,
    approvalAsking,
    textReplyNeeded,
    hold,
    handOver = noHandOver,
  }: OutcomeGeneration) {
    const modelGateway = yield* ModelGateway;
    const channel = yield* Channel;
    const pendingApprovals = yield* PendingApprovals;
    let earlier: readonly ModelStep[] = [];
    const records: OutcomeRecords = {
      refusedOutcomeTools: [],
      rejectedStubReplies: [],
      drafts: [],
    };
    const { refusedOutcomeTools, rejectedStubReplies, drafts } = records;
    const draftingContext =
      yield* Effect.context<
        Effect.Services<ReturnType<ReturnType<typeof ownerAskingOf>>>
      >();
    const askingOwner = ownerAskingOf({
      asking: approvalAsking,
      turnEventId: eventId,
      trust: turnGate.trust,
      tools,
      drafts,
    });
    const askOwner = (call: ApprovalRequestedCall) =>
      askingOwner(call).pipe(Effect.provide(draftingContext), Effect.orDie);
    const outsideChangesOfRun = callReview.outsideChanges.pipe(
      Effect.map((outsideCalls) => ({
        outsideCalls,
        readOutsideText: turnGate.trust.readOwnOutsideText(),
      }))
    );
    const runWithoutOwnerWords = turnGate.runWithoutOwnerWords === true;
    const placeToolHost = yield* ToolPlacement;
    const toolHost = yield* placeToolHost(
      hold.guarded(
        inProcessToolHost({
          tools,
          turnGate: {
            ...turnGate,
            approvalMode: approvalAsking._tag,
            callReview,
            askOwner,
          },
          deadlineAtMillis: request.deadlineAtMillis,
        })
      )
    );

    for (;;) {
      yield* hold.checkpoint;
      const stepLimit = request.stepLimit - earlier.length;
      const generated = yield* modelGateway
        .generate({
          ...request,
          toolHost,
          eventId,
          isTracedByCaller: true,
          messages: [
            ...request.messages,
            ...earlier.flatMap((step) => step.responseMessages),
          ],
          stepLimit,
        })
        .pipe(
          Effect.map((reply) => ({ _tag: "Replied", reply }) as const),
          Effect.catchTags({
            ModelUnavailable: (error) =>
              Effect.succeed({ _tag: "ModelFailed", error } as const),
            StepLimitReached: (error) =>
              Effect.succeed({ _tag: "ModelFailed", error } as const),
          })
        );
      yield* hold.checkpoint;
      if (generated._tag === "ModelFailed") {
        return failedModelCall(records, generated.error, earlier);
      }
      drafts.push(
        ...(yield* pendingApprovals
          .adoptToolDrafts({
            turnEventId: eventId,
            trustLevel: turnGate.trust.current(),
            adoptedIds: drafts.map(
              ({ pendingApprovalId }) => pendingApprovalId
            ),
          })
          .pipe(Effect.orDie))
      );
      const reply = withWrittenOutcomeCalled(
        {
          ...generated.reply,
          text: withoutCodeStatuses(generated.reply.text),
        },
        tools,
        defaultReaction
      );
      const steps = [...earlier, ...reply.steps];
      const replied = (
        finalSteps: readonly ModelStep[],
        kind: OutcomeKind,
        reaction?: ReactionOutcome
      ) => repliedWith(records, { reply, steps: finalSteps, kind, reaction });
      const calls = reply.endedWith;
      if (callReview.stopsTurn() || reply.awaitingApproval.length > 0) {
        const answered = yield* Effect.forEach(reply.awaitingApproval, (call) =>
          askingOwner(call).pipe(
            Effect.map((drafted) => approvalResultOf(call, drafted))
          )
        );
        const stopped = callReview.stopsTurn();
        refusedOutcomeTools.push(...calls.map((call) => call.name));
        earlier = closeLastStep(steps, [
          ...answered,
          ...sameOutputFor(
            calls,
            stopped ? reviewStoppedReason : outcomeWhileApprovalWaitsMessage,
            true
          ),
        ]);
        if (stopped) {
          return replied(earlier, "reply");
        }
        if (earlier.length >= request.stepLimit) {
          return reachedStepLimit(
            records,
            { reply, steps: earlier },
            request.stepLimit
          );
        }
        continue;
      }
      const run = {
        eventId,
        steps,
        earlierMessages,
        tools,
        approvalWaits: drafts.length > 0,
        textReplyNeeded,
        outsideChanges: yield* outsideChangesOfRun,
        runWithoutOwnerWords,
      };
      if (calls.length === 0) {
        const end = yield* endWithoutCallOf(reply.text, run);
        const rejection = rejectionOf(generated.reply.text, end);
        if (rejection !== undefined) {
          rejectedStubReplies.push(generated.reply.text);
          earlier = withoutReplyText(steps);
          if (rejectedStubReplies.length > stubReplyRetries) {
            return unusableReply(records, { reply, steps: earlier }, rejection);
          }
          if (earlier.length >= request.stepLimit) {
            return reachedStepLimit(
              records,
              { reply, steps: earlier },
              request.stepLimit
            );
          }
          continue;
        }
        if (missesNeededText({ textReplyNeeded, drafts, text: reply.text })) {
          return unusableReply(
            records,
            { reply, steps },
            noTextForNeededReplyReason
          );
        }
        return end === "reaction"
          ? replied(steps, "reaction", { emoji: defaultReaction })
          : repliedWith(records, {
              ...withTextOfOffer({ reply, steps }, drafts),
              kind: "reply",
            });
      }
      const refusal = yield* refusalOfCalls(calls, run, handOver);
      if (refusal === undefined) {
        const requested = requestedEmojiOf(calls);
        if (requested === undefined) {
          return replied(
            closeLastStep(
              steps,
              sameOutputFor(calls, silentOutputOf(calls), false)
            ),
            "silent"
          );
        }
        const reaction = reactionFor(
          requested,
          channel.allowedReaction,
          defaultReaction
        );
        return replied(
          closeLastStep(
            steps,
            sameOutputFor(calls, reactionAcceptedOutput(reaction.emoji), false)
          ),
          "reaction",
          reaction
        );
      }
      refusedOutcomeTools.push(...calls.map((call) => call.name));
      earlier = closeLastStep(steps, sameOutputFor(calls, refusal, true));
      if (earlier.length >= request.stepLimit) {
        return reachedStepLimit(
          records,
          { reply, steps: earlier },
          request.stepLimit
        );
      }
    }
  }
);
