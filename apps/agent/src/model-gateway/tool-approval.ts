import type { ToolApprovalStatus } from "ai";
import { Effect, Option } from "effect";

import type { AllowRuleSubject } from "../approval/allow-rule.ts";
import {
  decisionAfterAllowRule,
  decisionAfterReview,
  endedAllowRuleReason,
  gateDecisionOf,
  reviewStoppedReason,
} from "../approval/tool-gate.ts";
import type {
  GateDecision,
  ReviewVerdict,
  SettledGateDecision,
} from "../approval/tool-gate.ts";
import type { TurnTrust } from "../approval/turn-trust.ts";
import { toolNamed } from "./agent-tool.ts";
import type { AgentTool, AgentTools, ToolExecutionGate } from "./agent-tool.ts";

export interface TurnGate {
  readonly trust: TurnTrust;
  readonly asksOwnerForApproval: boolean;
  readonly callReview?: CallReview;
}

export interface ReviewedCall {
  readonly toolCallId: string;
  readonly toolName: string;
  readonly input: unknown;
}

export interface CallReview {
  readonly verdictOf: (call: ReviewedCall) => Effect.Effect<ReviewVerdict>;
  readonly activeRuleFor: (
    subject: AllowRuleSubject
  ) => Effect.Effect<Option.Option<string>>;
  readonly allowingRuleOf: (
    call: ReviewedCall,
    subject: AllowRuleSubject
  ) => Effect.Effect<Option.Option<string>>;
  readonly stopsTurn: () => boolean;
}

export const alwaysAskReview: CallReview = {
  verdictOf: () => Effect.succeed({ _tag: "Ask" }),
  activeRuleFor: () => Effect.succeedNone,
  allowingRuleOf: () => Effect.succeedNone,
  stopsTurn: () => false,
};

export interface CallReviewers {
  readonly verdictOf: (call: ReviewedCall) => Promise<ReviewVerdict>;
  readonly allowingRuleOf: (
    call: ReviewedCall,
    subject: AllowRuleSubject
  ) => Promise<Option.Option<string>>;
}

export interface AllowRuleRun {
  readonly allowRuleId: string;
  readonly subject: AllowRuleSubject;
}

export interface AllowRuleRuns {
  readonly allowed: Map<string, AllowRuleRun>;
  readonly endedBeforeRun: Set<string>;
}

export const noAllowRuleRuns = (): AllowRuleRuns => ({
  allowed: new Map(),
  endedBeforeRun: new Set(),
});

const reviewStopped: SettledGateDecision = {
  _tag: "Deny",
  reason: reviewStoppedReason,
};

const allowRuleEnded: SettledGateDecision = {
  _tag: "Deny",
  reason: endedAllowRuleReason,
};

const turnIsStopped = ({ callReview }: TurnGate) =>
  callReview?.stopsTurn() === true;

const decisionOfGate = (
  tool: AgentTool,
  input: unknown,
  turnGate: TurnGate
): GateDecision =>
  turnIsStopped(turnGate) && tool.riskClassOf(input) === "change"
    ? reviewStopped
    : gateDecisionOf({
        tool,
        input,
        trustLevel: turnGate.trust.current(),
        sourceConnections: turnGate.trust.sourceConnections(),
        asksOwnerForApproval: turnGate.asksOwnerForApproval,
      });

interface ToolCheck {
  readonly turnGate: TurnGate;
  readonly allowRuleRuns: AllowRuleRuns;
}

const decisionOfAllowRuleRun = Effect.fnUntraced(
  function* decisionOfAllowRuleRun(
    toolCallId: string,
    { allowRuleId, subject }: AllowRuleRun,
    { turnGate, allowRuleRuns }: ToolCheck
  ) {
    if (turnIsStopped(turnGate)) {
      return reviewStopped;
    }
    const { callReview = alwaysAskReview } = turnGate;
    const active = yield* callReview.activeRuleFor(subject);
    if (Option.contains(active, allowRuleId)) {
      return decisionAfterAllowRule(allowRuleId);
    }
    allowRuleRuns.endedBeforeRun.add(toolCallId);
    return allowRuleEnded;
  }
);

export const toolExecutionGateOf =
  (tool: AgentTool, check: ToolCheck): ToolExecutionGate =>
  ({ toolCallId, input }) => {
    const run = check.allowRuleRuns.allowed.get(toolCallId);
    return run === undefined
      ? Effect.sync(() => decisionOfGate(tool, input, check.turnGate))
      : decisionOfAllowRuleRun(toolCallId, run, check);
  };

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

interface ApprovalCheck extends ToolCheck {
  readonly reviewers: CallReviewers;
}

const settledDecisionOf = async (
  call: ReviewedCall,
  decision: GateDecision,
  { turnGate, reviewers, allowRuleRuns }: ApprovalCheck
): Promise<SettledGateDecision> => {
  if (decision._tag === "AskReviewer") {
    return decisionAfterReview(
      await reviewers.verdictOf(call),
      turnGate.asksOwnerForApproval
    );
  }
  if (decision._tag !== "CheckAllowRule") {
    return decision;
  }
  if (turnIsStopped(turnGate)) {
    return decisionAfterAllowRule(undefined);
  }
  const allowRuleId = Option.getOrUndefined(
    await reviewers.allowingRuleOf(call, decision.subject)
  );
  if (allowRuleId !== undefined) {
    allowRuleRuns.allowed.set(call.toolCallId, {
      allowRuleId,
      subject: decision.subject,
    });
  }
  return decisionAfterAllowRule(allowRuleId);
};

export const approvalStatusOf =
  (tools: AgentTools, check: ApprovalCheck) =>
  async ({
    toolCall,
  }: {
    readonly toolCall: ReviewedCall;
  }): Promise<ToolApprovalStatus> => {
    check.allowRuleRuns.allowed.delete(toolCall.toolCallId);
    const tool = toolNamed(tools, toolCall.toolName);
    if (tool === undefined) {
      return "not-applicable";
    }
    return approvalStatusOfDecision(
      await settledDecisionOf(
        toolCall,
        decisionOfGate(tool, toolCall.input, check.turnGate),
        check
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
