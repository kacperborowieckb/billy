import type { ToolApprovalStatus } from "ai";
import { Effect, Option } from "effect";

import {
  decisionAfterReview,
  gateDecisionOf,
  reviewStoppedReason,
  unaskedChangeLimitReason,
} from "../approval/tool-gate.ts";
import type {
  ApprovalMode,
  GateDecision,
  ReviewVerdict,
  SettledGateDecision,
} from "../approval/tool-gate.ts";
import type { TurnTrust } from "../approval/turn-trust.ts";
import { toolNamed } from "./agent-tool.ts";
import type { AgentTool, AgentTools, ToolInputGate } from "./agent-tool.ts";
import type { UntappedRun } from "./untapped-run.ts";

export interface TurnGate {
  readonly trust: TurnTrust;
  readonly approvalMode: ApprovalMode;
  readonly callReview?: CallReview;
  readonly ranWithoutTap?: UntappedCallObserver;
}

export interface UntappedCall extends UntappedRun {
  readonly toolName: string;
}

export type UntappedCallObserver = (call: UntappedCall) => Effect.Effect<void>;

export interface ReviewedCall {
  readonly toolCallId: string;
  readonly toolName: string;
  readonly input: unknown;
  readonly buttonName?: string;
}

export type UndoableChangeReview = "ReviewOwnerRequest" | "NoOwnerRequest";

export interface CallReview {
  readonly verdictOf: (call: ReviewedCall) => Effect.Effect<ReviewVerdict>;
  readonly stopsTurn: () => boolean;
  readonly changeLimitReached: Effect.Effect<boolean>;
  readonly admitUndoableChange: (
    call: ReviewedCall,
    review: UndoableChangeReview
  ) => Effect.Effect<Option.Option<string>>;
  readonly unallowedChanges: Effect.Effect<ReadonlySet<string>>;
}

export const alwaysAskReview: CallReview = {
  verdictOf: () => Effect.succeed({ _tag: "Ask" }),
  stopsTurn: () => false,
  changeLimitReached: Effect.succeed(false),
  admitUndoableChange: () => Effect.succeedNone,
  unallowedChanges: Effect.succeed(new Set<string>()),
};

const stopsChange = (
  tool: AgentTool,
  input: unknown,
  { callReview }: TurnGate
) => callReview?.stopsTurn() === true && tool.riskClassOf(input) === "change";

export const toolInputGateOf =
  (tool: AgentTool, turnGate: TurnGate): ToolInputGate =>
  (input) =>
    stopsChange(tool, input, turnGate)
      ? { _tag: "Deny", reason: reviewStoppedReason }
      : gateDecisionOf({
          tool,
          input,
          trustLevel: turnGate.trust.current(),
          sourceConnections: turnGate.trust.sourceConnections(),
          approvalMode: turnGate.approvalMode,
        });

const approvalStatusOfDecision = (
  decision: SettledGateDecision
): ToolApprovalStatus => {
  if (decision._tag === "Deny") {
    return { type: "denied", reason: decision.reason };
  }
  if (decision._tag !== "AskOwner") {
    return "not-applicable";
  }
  return decision.reviewerReason === undefined
    ? "user-approval"
    : { type: "user-approval", reason: decision.reviewerReason };
};

const runsAChange = (tool: AgentTool, input: unknown, decision: GateDecision) =>
  decision._tag !== "Deny" &&
  decision._tag !== "AskOwner" &&
  tool.riskClassOf(input) === "change";

interface DecidedCall {
  readonly tool: AgentTool;
  readonly call: ReviewedCall;
  readonly turnGate: TurnGate;
  readonly callReview: CallReview;
}

const settledDecisionOf = Effect.fnUntraced(function* settledDecisionOf({
  tool,
  call,
  turnGate,
  callReview,
}: DecidedCall) {
  const decision = toolInputGateOf(tool, turnGate)(call.input);
  if (
    runsAChange(tool, call.input, decision) &&
    (yield* callReview.changeLimitReached)
  ) {
    return { _tag: "Deny", reason: unaskedChangeLimitReason } as const;
  }
  if (decision._tag === "AskReviewer") {
    return decisionAfterReview(
      yield* callReview.verdictOf(call),
      turnGate.approvalMode
    );
  }
  if (decision._tag !== "RunUndoableChange") {
    return decision;
  }
  const refusal = yield* callReview.admitUndoableChange(
    call,
    turnGate.approvalMode === "AskOwner"
      ? "ReviewOwnerRequest"
      : "NoOwnerRequest"
  );
  return Option.match(refusal, {
    onNone: () => decision,
    onSome: (reason) => ({ _tag: "Deny", reason }) as const,
  });
});

interface Reviewing {
  readonly callReview: CallReview;
  readonly runPromise: <Output>(
    effect: Effect.Effect<Output>
  ) => Promise<Output>;
}

export const approvalStatusOf =
  (
    tools: AgentTools,
    turnGate: TurnGate,
    { callReview, runPromise }: Reviewing
  ) =>
  async ({
    toolCall,
  }: {
    readonly toolCall: ReviewedCall;
  }): Promise<ToolApprovalStatus> => {
    const tool = toolNamed(tools, toolCall.toolName);
    if (tool === undefined) {
      return "not-applicable";
    }
    return approvalStatusOfDecision(
      await runPromise(
        settledDecisionOf({ tool, call: toolCall, turnGate, callReview })
      )
    );
  };

const anyBlockedInput = "{}";

export const blockedCallReachingTheGate =
  (tools: AgentTools) =>
  <Call extends { readonly toolName: string; readonly input: string }>({
    toolCall,
  }: {
    readonly toolCall: Call;
  }): Promise<Call | null> =>
    Promise.resolve(
      toolNamed(tools, toolCall.toolName)?.riskClass === "blocked"
        ? { ...toolCall, input: anyBlockedInput }
        : null
    );
