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

export type AllowRuleRuns = Map<string, AllowRuleRun>;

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

const decisionOfAllowRuleRun = (
  { allowRuleId, subject }: AllowRuleRun,
  turnGate: TurnGate
): Effect.Effect<GateDecision> => {
  if (turnIsStopped(turnGate)) {
    return Effect.succeed(reviewStopped);
  }
  const { callReview = alwaysAskReview } = turnGate;
  return callReview
    .activeRuleFor(subject)
    .pipe(
      Effect.map((active) =>
        Option.contains(active, allowRuleId)
          ? decisionAfterAllowRule(allowRuleId)
          : allowRuleEnded
      )
    );
};

export const toolExecutionGateOf =
  (
    tool: AgentTool,
    turnGate: TurnGate,
    allowRuleRuns: AllowRuleRuns
  ): ToolExecutionGate =>
  ({ toolCallId, input }) => {
    const allowRuleRun = allowRuleRuns.get(toolCallId);
    return allowRuleRun === undefined
      ? Effect.sync(() => decisionOfGate(tool, input, turnGate))
      : decisionOfAllowRuleRun(allowRuleRun, turnGate);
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

interface ApprovalCheck {
  readonly turnGate: TurnGate;
  readonly reviewers: CallReviewers;
  readonly allowRuleRuns: AllowRuleRuns;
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
    allowRuleRuns.set(call.toolCallId, {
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
    check.allowRuleRuns.delete(toolCall.toolCallId);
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
