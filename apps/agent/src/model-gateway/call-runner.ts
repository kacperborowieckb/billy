import { Effect, Option } from "effect";

import {
  approvalUnavailableRefusal,
  waitingOutputOfDraft,
} from "../approval/draft-approval.ts";
import type { ToolResultOfTurn } from "../approval/source-connections.ts";
import type { SettledGateDecision } from "../approval/tool-gate.ts";
import type { DenyCode } from "../tracing/friction-values.ts";
import { toolNamed } from "./agent-tool.ts";
import type {
  AgentTool,
  AgentTools,
  ApprovedCall,
  RunObservers,
} from "./agent-tool.ts";
import {
  alwaysAskReview,
  settledDecisionOf,
  toolInputGateOf,
} from "./tool-approval.ts";
import type { ReviewedCall, TurnGate } from "./tool-approval.ts";
import { ToolFailed } from "./tool-failed.ts";

export const toolNotInTurnReason =
  "This tool is not in the tool set of this Turn, so code did not run it";

export interface TypedCall extends ReviewedCall {
  readonly modelStepKey: number;
}

export type CallOutcome =
  | { readonly _tag: "Ran"; readonly output: unknown }
  | {
      readonly _tag: "WaitsForOwner";
      readonly pendingApprovalId: string;
      readonly output: string;
    }
  | { readonly _tag: "Refused"; readonly reason: string };

export interface NestedCalls {
  readonly holds: (toolName: string) => boolean;
  readonly run: (call: TypedCall) => Effect.Effect<CallOutcome, ToolFailed>;
  readonly readResult: (result: ToolResultOfTurn) => void;
}

export interface TurnCalls {
  readonly tools: AgentTools;
  readonly turnGate: TurnGate;
}

export interface CallRunner {
  readonly decisionOf: (
    call: ReviewedCall
  ) => Effect.Effect<Option.Option<SettledGateDecision>>;
  readonly runDecided: (call: TypedCall) => Effect.Effect<unknown, ToolFailed>;
  readonly run: (call: TypedCall) => Effect.Effect<CallOutcome, ToolFailed>;
}

const runObserversOf = (
  toolName: string,
  { ranWithoutTap, trust }: TurnGate,
  nestedCalls: NestedCalls
): RunObservers => ({
  ranWithoutTap:
    ranWithoutTap === undefined
      ? undefined
      : (run) => ranWithoutTap({ ...run, toolName }),
  turnIsUntrusted: () => trust.current() === "untrusted",
  nestedCalls,
});

const reportedDenial = (
  { deniedCall }: TurnGate,
  { toolName, toolCallId, input }: ReviewedCall,
  { tool, code }: { readonly tool: AgentTool; readonly code: DenyCode }
) =>
  deniedCall === undefined
    ? Effect.void
    : deniedCall({
        toolName,
        toolCallId,
        input,
        callClass: tool.callClassOf(input),
        code,
      });

const refused = (reason: string): CallOutcome => ({ _tag: "Refused", reason });

const askedOwner = (
  { askOwner }: TurnGate,
  { toolCallId, toolName, input }: ReviewedCall,
  reviewerReason: string | undefined
): Effect.Effect<CallOutcome> =>
  askOwner === undefined
    ? Effect.succeed(refused(approvalUnavailableRefusal))
    : askOwner({
        callId: toolCallId,
        name: toolName,
        input,
        ...(reviewerReason === undefined ? {} : { reviewerReason }),
      }).pipe(
        Effect.map((drafted): CallOutcome =>
          drafted._tag === "Drafted"
            ? {
                _tag: "WaitsForOwner",
                pendingApprovalId: drafted.draft.pendingApprovalId,
                output: waitingOutputOfDraft(drafted),
              }
            : refused(drafted.reason)
        )
      );

const outcomeBeforeRun = (
  turnGate: TurnGate,
  call: ReviewedCall,
  decision: SettledGateDecision
): Effect.Effect<CallOutcome> | undefined => {
  if (decision._tag === "Deny") {
    return Effect.succeed(refused(decision.reason));
  }
  if (decision._tag === "AskOwner") {
    return askedOwner(turnGate, call, decision.reviewerReason);
  }
  return undefined;
};

export const callRunnerOf = ({
  tools,
  turnGate: gate,
}: TurnCalls): CallRunner => {
  const callReview = gate.callReview ?? alwaysAskReview;
  const turnGate = { ...gate, callReview };
  const decisionOf = (call: ReviewedCall) => {
    const tool = toolNamed(tools, call.toolName);
    if (tool === undefined) {
      return Effect.succeedNone;
    }
    return settledDecisionOf({ tool, call, turnGate, callReview }).pipe(
      Effect.tap((decision) =>
        decision._tag === "Deny"
          ? reportedDenial(turnGate, call, { tool, code: decision.code })
          : Effect.void
      ),
      Effect.map(Option.some)
    );
  };

  const runDecided = ({ modelStepKey, ...call }: TypedCall) => {
    const tool = toolNamed(tools, call.toolName);
    if (tool === undefined) {
      return Effect.fail(new ToolFailed({ message: toolNotInTurnReason }));
    }
    const decision = toolInputGateOf(tool, turnGate)(
      call.input,
      call.toolCallId
    );
    if (decision._tag === "Deny") {
      return reportedDenial(turnGate, call, {
        tool,
        code: decision.code,
      }).pipe(
        Effect.andThen(
          Effect.fail(new ToolFailed({ message: decision.reason }))
        )
      );
    }
    return tool.runAllowed(
      decision,
      { input: call.input, toolCallId: call.toolCallId, modelStepKey },
      runObserversOf(call.toolName, turnGate, nestedCalls)
    );
  };

  const run = Effect.fnUntraced(function* run(call: TypedCall) {
    const tool = toolNamed(tools, call.toolName);
    if (tool === undefined) {
      return refused(toolNotInTurnReason);
    }
    const decoded = yield* tool.decodedInputOf(call.input);
    const input =
      tool.chosenInputOf === undefined
        ? decoded
        : yield* tool.chosenInputOf(decoded);
    const decidedCall = { ...call, input };
    const decision = yield* decisionOf(decidedCall);
    if (Option.isNone(decision)) {
      return refused(toolNotInTurnReason);
    }
    const beforeRun = outcomeBeforeRun(turnGate, decidedCall, decision.value);
    if (beforeRun !== undefined) {
      return yield* beforeRun;
    }
    const output = yield* runDecided(decidedCall);
    return { _tag: "Ran", output } satisfies CallOutcome;
  });

  const nestedCalls: NestedCalls = {
    holds: (toolName) => toolNamed(tools, toolName) !== undefined,
    run,
    readResult: (result) => gate.trust.readToolResults([result]),
  };

  return { decisionOf, runDecided, run };
};

export interface TappedCall {
  readonly tool: AgentTool;
  readonly frozenInput: unknown;
  readonly approved: ApprovedCall;
}

export const runTappedCall = ({ tool, frozenInput, approved }: TappedCall) =>
  tool.executeApproved(frozenInput, approved);
