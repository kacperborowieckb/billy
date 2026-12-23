import type { ModelMessage } from "ai";
import { Effect } from "effect";

import { PendingApprovals } from "../approval/pending-approvals.ts";
import { reviewStoppedReason } from "../approval/tool-gate.ts";
import { Channel } from "../channels/channel.ts";
import type { AgentTools } from "../model-gateway/agent-tool.ts";
import { inProcessToolHost } from "../model-gateway/in-process-tool-host.ts";
import { ModelGateway } from "../model-gateway/model-gateway.ts";
import type { ModelRequest } from "../model-gateway/model-gateway.ts";
import type {
  ApprovalRequestedCall,
  ModelStep,
} from "../model-gateway/model-step.ts";
import type { CallReview, TurnGate } from "../model-gateway/tool-approval.ts";
import { ToolPlacement } from "../model-gateway/tool-host.ts";
import type { RunHold } from "../own-work/held-run.ts";
import { ownerAskingOf } from "./approval-step.ts";
import type { ApprovalAsking } from "./approval-step.ts";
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
  defaultReactionAllowed,
  outcomeWhileApprovalWaitsMessage,
  refusalOfOutcomeTool,
} from "./outcome-refusal.ts";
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
}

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
      const { reply } = generated;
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
      if (calls.length === 0) {
        if (holdsOnlyStubs(reply.text)) {
          rejectedStubReplies.push(reply.text);
          earlier = withoutReplyText(steps);
          if (rejectedStubReplies.length > stubReplyRetries) {
            return unusableReply(
              records,
              { reply, steps: earlier },
              stubOnlyReplyReason
            );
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
        const reactionInstead =
          drafts.length === 0 &&
          reply.text.trim().length === 0 &&
          (yield* defaultReactionAllowed({
            eventId,
            steps,
            earlierMessages,
            tools,
            approvalWaits: false,
            textReplyNeeded,
            outsideChanges: yield* callReview.outsideChanges,
          }));
        return reactionInstead
          ? replied(steps, "reaction", { emoji: defaultReaction })
          : repliedWith(records, {
              ...withTextOfOffer({ reply, steps }, drafts),
              kind: "reply",
            });
      }
      const outsideChanges = yield* callReview.outsideChanges;
      const refusals: readonly (string | undefined)[] = yield* Effect.all(
        calls.map((call) =>
          refusalOfOutcomeTool({
            eventId,
            name: call.name,
            steps,
            earlierMessages,
            tools,
            approvalWaits: drafts.length > 0,
            textReplyNeeded,
            outsideChanges,
          })
        )
      );
      const refusal = refusals.find((found) => found !== undefined);
      if (refusal === undefined) {
        const requested = requestedEmojiOf(calls);
        if (requested === undefined) {
          return replied(
            closeLastStep(
              steps,
              sameOutputFor(calls, silenceAcceptedOutput, false)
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
