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
import type {
  ScriptReadFailureKind,
  ScriptReadRefusal,
  ScriptReadSink,
  ToolReadResult,
} from "./script-read.ts";
import {
  alwaysAskReview,
  settledDecisionOf,
  toolInputGateOf,
} from "./tool-approval.ts";
import type { ReviewedCall, TurnGate } from "./tool-approval.ts";
import { ToolFailed } from "./tool-failed.ts";
import { toolOfCall } from "./tool-of-call.ts";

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

export interface ChosenCall {
  readonly tool: AgentTool;
  readonly input: unknown;
}

export type ReadCallOutcome =
  | {
      readonly _tag: "Ran";
      readonly call: ChosenCall;
      readonly decision: SettledGateDecision["_tag"];
      readonly output: unknown;
      readonly result: ToolReadResult | undefined;
    }
  | {
      readonly _tag: "NeedsOwner";
      readonly call: ChosenCall;
      readonly decision: SettledGateDecision["_tag"];
    }
  | {
      readonly _tag: "Refused";
      readonly call: ChosenCall | undefined;
      readonly decision: SettledGateDecision["_tag"] | undefined;
      readonly reason: ScriptReadRefusal;
    }
  | {
      readonly _tag: "Failed";
      readonly call: ChosenCall;
      readonly decision: SettledGateDecision["_tag"];
      readonly kind: ScriptReadFailureKind;
    };

export interface NestedCalls {
  readonly holds: (toolName: string) => boolean;
  readonly run: (call: TypedCall) => Effect.Effect<CallOutcome, ToolFailed>;
  readonly runRead: (call: TypedCall) => Effect.Effect<ReadCallOutcome>;
  readonly readResult: (result: ToolResultOfTurn) => void;
  readonly deadlineAtMillis: number | undefined;
}

export interface TurnCalls {
  readonly tools: AgentTools;
  readonly turnGate: TurnGate;
  readonly deadlineAtMillis?: number | undefined;
}

export interface CallRunner {
  readonly decisionOf: (
    call: ReviewedCall
  ) => Effect.Effect<Option.Option<SettledGateDecision>>;
  readonly runDecided: (call: TypedCall) => Effect.Effect<unknown, ToolFailed>;
  readonly run: (call: TypedCall) => Effect.Effect<CallOutcome, ToolFailed>;
  readonly runRead: (call: TypedCall) => Effect.Effect<ReadCallOutcome>;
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
  turnTrust: trust,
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

const refusedRead = (
  reason: ScriptReadRefusal,
  call?: ChosenCall,
  decision?: SettledGateDecision["_tag"]
): ReadCallOutcome => ({ _tag: "Refused", call, decision, reason });

const chosenReadOf = (tool: AgentTool, input: unknown) =>
  tool.decodedInputOf(input).pipe(
    Effect.mapError(() => "invalid_input" as const),
    Effect.flatMap((decoded) =>
      tool.chosenInputOf === undefined
        ? Effect.succeed(decoded)
        : tool
            .chosenInputOf(decoded)
            .pipe(Effect.mapError(() => "tool_refused" as const))
    )
  );

const failedReadOf = (
  failure: ToolFailed,
  kept: ToolReadResult | undefined,
  ran: {
    readonly call: ChosenCall;
    readonly decision: SettledGateDecision["_tag"];
  }
): ReadCallOutcome => {
  if (kept?.status === "failed") {
    return { _tag: "Failed", ...ran, kind: kept.kind };
  }
  return failure.unconfirmed === true
    ? { _tag: "Failed", ...ran, kind: "failed" }
    : refusedRead("tool_refused", ran.call, ran.decision);
};

export const callRunnerOf = ({
  tools,
  turnGate: gate,
  deadlineAtMillis,
}: TurnCalls): CallRunner => {
  const callReview = gate.callReview ?? alwaysAskReview;
  const turnGate = { ...gate, callReview };
  const decisionOf = (call: ReviewedCall) => {
    const tool = toolOfCall(tools, call);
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

  const runDecidedWith = (
    { modelStepKey, ...call }: TypedCall,
    scriptRead?: ScriptReadSink
  ) => {
    const tool = toolOfCall(tools, call);
    if (tool === undefined) {
      return Effect.fail(new ToolFailed({ message: toolNotInTurnReason }));
    }
    const decision = toolInputGateOf(
      { tool, toolName: call.toolName },
      turnGate
    )(call.input, call.toolCallId);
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
      {
        input: call.input,
        toolCallId: call.toolCallId,
        modelStepKey,
        ...(scriptRead === undefined ? {} : { scriptRead }),
      },
      runObserversOf(call.toolName, turnGate, nestedCalls)
    );
  };

  const runDecided = (call: TypedCall) => runDecidedWith(call);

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

  const runRead = Effect.fnUntraced(function* runRead(
    call: TypedCall
  ): Effect.fn.Return<ReadCallOutcome> {
    const tool = toolNamed(tools, call.toolName);
    if (tool === undefined) {
      return refusedRead("not_in_turn");
    }
    const chosen = yield* chosenReadOf(tool, call.input).pipe(Effect.result);
    if (chosen._tag === "Failure") {
      return refusedRead(chosen.failure);
    }
    const input = chosen.success;
    const chosenCall = { tool, input };
    if (tool.callClassOf(input) !== "Read") {
      return refusedRead("make_it_an_intent", chosenCall);
    }
    const decidedCall = { ...call, input };
    const decision = yield* decisionOf(decidedCall);
    if (Option.isNone(decision)) {
      return refusedRead("not_in_turn", chosenCall);
    }
    const settled = decision.value;
    if (settled._tag === "Deny") {
      return refusedRead(settled.code, chosenCall, settled._tag);
    }
    if (settled._tag === "AskOwner") {
      return { _tag: "NeedsOwner", call: chosenCall, decision: settled._tag };
    }
    let result: ToolReadResult | undefined;
    const ran = yield* runDecidedWith(decidedCall, {
      keep: (kept) => {
        result = kept;
      },
    }).pipe(Effect.result);
    if (ran._tag === "Failure") {
      return failedReadOf(ran.failure, result, {
        call: chosenCall,
        decision: settled._tag,
      });
    }
    gate.trust.readToolResults([
      {
        toolCallId: call.toolCallId,
        toolName: call.toolName,
        input,
        output: ran.success,
      },
    ]);
    return {
      _tag: "Ran",
      call: chosenCall,
      decision: settled._tag,
      output: ran.success,
      result,
    };
  });

  const nestedCalls: NestedCalls = {
    holds: (toolName) => toolNamed(tools, toolName) !== undefined,
    run,
    runRead,
    readResult: (result) => gate.trust.readToolResults([result]),
    deadlineAtMillis,
  };

  return { decisionOf, runDecided, run, runRead };
};

export interface TappedCall {
  readonly tool: AgentTool;
  readonly frozenInput: unknown;
  readonly approved: ApprovedCall;
}

export const runTappedCall = ({ tool, frozenInput, approved }: TappedCall) =>
  tool.executeApproved(frozenInput, approved);
