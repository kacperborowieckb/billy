import type { ToolApprovalStatus } from "ai";
import { Effect, Option } from "effect";

import { changesWithoutTap } from "../approval/call-class.ts";
import { grantCoverOf } from "../approval/covered-call.ts";
import { tracedValueSourcesOf } from "../approval/deciding-values.ts";
import type { CallGrant } from "../approval/grant.ts";
import {
  decisionAfterReview,
  fileTextTapDecision,
  gateDecisionOf,
  reviewStoppedReason,
  runGranted,
  runInOwnerWords,
  runsAChangeWithoutTapOf,
  unaskedChangeLimitReason,
} from "../approval/tool-gate.ts";
import type {
  ApprovalMode,
  GateDecision,
  GrantTextVerdict,
  LastingCardVerdict,
  SettledGateDecision,
} from "../approval/tool-gate.ts";
import type { TurnTrust } from "../approval/turn-trust.ts";
import type { ValueSource } from "../approval/value-source.ts";
import { toolNamed } from "./agent-tool.ts";
import type { AgentTool, AgentTools, ToolInputGate } from "./agent-tool.ts";
import type { DeniedRun } from "./denied-run.ts";
import type { UntappedRun } from "./untapped-run.ts";
import { observedValueSourceOf } from "./value-source-log.ts";
import type { ValueSourceLog } from "./value-source-log.ts";

export interface TurnGate {
  readonly trust: TurnTrust;
  readonly approvalMode: ApprovalMode;
  readonly callReview?: CallReview;
  readonly ranWithoutTap?: UntappedCallObserver;
  readonly deniedCall?: DeniedCallObserver;
  readonly valueSourceLog?: ValueSourceLog;
}

export interface UntappedCall extends UntappedRun {
  readonly toolName: string;
}

export type UntappedCallObserver = (call: UntappedCall) => Effect.Effect<void>;

export interface DeniedCall extends DeniedRun {
  readonly toolName: string;
}

export type DeniedCallObserver = (call: DeniedCall) => Effect.Effect<void>;

export interface ReviewedCall {
  readonly toolCallId: string;
  readonly toolName: string;
  readonly input: unknown;
}

export interface CallReview {
  readonly grantTextVerdictOf: (
    call: ReviewedCall
  ) => Effect.Effect<GrantTextVerdict>;
  readonly lastingCardVerdictOf: (
    call: ReviewedCall
  ) => Effect.Effect<LastingCardVerdict>;
  readonly stopsTurn: () => boolean;
  readonly changeLimitReached: Effect.Effect<boolean>;
  readonly admitUndoableChange: (
    call: ReviewedCall,
    source: ValueSource
  ) => Effect.Effect<Option.Option<string>>;
  readonly outsideChanges: Effect.Effect<ReadonlySet<string>>;
  readonly isLiveGrant: (grant: CallGrant) => Effect.Effect<boolean>;
  readonly admitGrant: (
    toolCallId: string,
    grant: CallGrant
  ) => Effect.Effect<boolean>;
  readonly isGranted: (toolCallId: string) => boolean;
}

export const alwaysAskReview: CallReview = {
  grantTextVerdictOf: () => Effect.succeed({ _tag: "Ask" }),
  lastingCardVerdictOf: () => Effect.succeed({ _tag: "Ask" }),
  stopsTurn: () => false,
  changeLimitReached: Effect.succeed(false),
  admitUndoableChange: () => Effect.succeedNone,
  outsideChanges: Effect.succeed(new Set<string>()),
  isLiveGrant: () => Effect.succeed(false),
  admitGrant: () => Effect.succeed(false),
  isGranted: () => false,
};

const stopsChange = (
  tool: AgentTool,
  input: unknown,
  { callReview }: TurnGate
) => callReview?.stopsTurn() === true && changesWithoutTap(tool, input);

const gateOf = (
  tool: AgentTool,
  input: unknown,
  turnGate: TurnGate
): GateDecision =>
  stopsChange(tool, input, turnGate)
    ? { _tag: "Deny", reason: reviewStoppedReason, code: "review_stopped" }
    : gateDecisionOf({
        tool,
        input,
        readOutsideText: turnGate.trust.current() === "untrusted",
        sourceConnections: turnGate.trust.sourceConnections(),
        approvalMode: turnGate.approvalMode,
        ownerWords: Option.getOrUndefined(turnGate.trust.ownerWords()),
      });

export const toolInputGateOf =
  (tool: AgentTool, turnGate: TurnGate): ToolInputGate =>
  (input, toolCallId) => {
    if (
      toolCallId !== undefined &&
      turnGate.callReview?.isGranted(toolCallId) === true
    ) {
      return runGranted;
    }
    return gateOf(tool, input, turnGate);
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

const runsAChange = (tool: AgentTool, input: unknown, decision: GateDecision) =>
  decision._tag !== "Deny" &&
  decision._tag !== "AskOwner" &&
  decision._tag !== "AskReviewer" &&
  decision._tag !== "RunFollowUp" &&
  changesWithoutTap(tool, input);

const ownerWordsDecisionOf = (
  tool: AgentTool,
  input: unknown,
  ownerWords: string
) =>
  (tool.ownerValuesNeededOf(input) ?? Effect.succeed([])).pipe(
    Effect.map((needed) =>
      tracedValueSourcesOf(needed, ownerWords).every(
        ({ source }) => source === "OwnerWords"
      )
        ? runInOwnerWords
        : ({ _tag: "AskOwner" } as const)
    ),
    Effect.orElseSucceed(() => ({ _tag: "AskOwner" }) as const)
  );

interface DecidedCall {
  readonly tool: AgentTool;
  readonly call: ReviewedCall;
  readonly turnGate: TurnGate;
  readonly callReview: CallReview;
}

type GrantOutcome =
  | { readonly _tag: "Admitted" }
  | { readonly _tag: "NotAdmitted"; readonly askReason?: string };

const notAdmitted: GrantOutcome = { _tag: "NotAdmitted" };

const admitted = (
  { call, callReview }: DecidedCall,
  grant: CallGrant
): Effect.Effect<GrantOutcome> =>
  callReview
    .admitGrant(call.toolCallId, grant)
    .pipe(
      Effect.map((isAdmitted) =>
        isAdmitted ? { _tag: "Admitted" } : notAdmitted
      )
    );

const grantOutcomeOf = Effect.fnUntraced(function* grantOutcomeOf(
  decided: DecidedCall
) {
  const { tool, call, turnGate, callReview } = decided;
  const grant = tool.grantOf(call.input);
  const ownerWords = Option.getOrUndefined(turnGate.trust.ownerWords());
  const { decidingValuesOf } = tool;
  if (
    grant === undefined ||
    ownerWords === undefined ||
    decidingValuesOf === undefined ||
    turnGate.approvalMode !== "AskOwner" ||
    turnGate.trust.gotUntrustedFileText() ||
    callReview.stopsTurn()
  ) {
    return notAdmitted;
  }
  const cover = yield* grantCoverOf(
    decidingValuesOf(call.input),
    grant,
    ownerWords
  );
  if (cover === "NotCovered" || !(yield* callReview.isLiveGrant(grant))) {
    return notAdmitted;
  }
  if (cover === "Covered") {
    return yield* admitted(decided, grant);
  }
  const verdict = yield* callReview.grantTextVerdictOf(call);
  if (verdict._tag === "Allow") {
    return yield* admitted(decided, grant);
  }
  return verdict.reason === undefined
    ? notAdmitted
    : ({ _tag: "NotAdmitted", askReason: verdict.reason } as const);
});

const hasDecidingValue = (tool: AgentTool, input: unknown) =>
  tool.decidingValuesOf === undefined
    ? Effect.succeed(false)
    : tool.decidingValuesOf(input).pipe(
        Effect.map((values) => values.length > 0),
        Effect.orElseSucceed(() => true)
      );

const ungrantedDecisionOf = Effect.fnUntraced(function* ungrantedDecisionOf(
  { tool, call, turnGate, callReview }: DecidedCall,
  source: ValueSource
) {
  const decision = gateOf(tool, call.input, turnGate);
  if (
    turnGate.trust.gotUntrustedFileText() &&
    runsAChangeWithoutTapOf({ tool, input: call.input }, decision) &&
    (yield* hasDecidingValue(tool, call.input))
  ) {
    return fileTextTapDecision(turnGate.approvalMode);
  }
  if (
    runsAChange(tool, call.input, decision) &&
    source === "Outside" &&
    (yield* callReview.changeLimitReached)
  ) {
    return {
      _tag: "Deny",
      reason: unaskedChangeLimitReason,
      code: "change_limit",
    } as const;
  }
  if (decision._tag === "CheckOwnerWords") {
    return yield* ownerWordsDecisionOf(tool, call.input, decision.ownerWords);
  }
  if (decision._tag === "AskReviewer") {
    return decisionAfterReview(yield* callReview.lastingCardVerdictOf(call));
  }
  if (decision._tag !== "RunUndoableChange") {
    return decision;
  }
  const refusal = yield* callReview.admitUndoableChange(call, source);
  return Option.match(refusal, {
    onNone: () => decision,
    onSome: (reason) =>
      ({ _tag: "Deny", reason, code: "operator_secret" }) as const,
  });
});

const withGrantAskReason = (
  decision: SettledGateDecision,
  askReason: string | undefined
): SettledGateDecision =>
  decision._tag === "AskOwner" &&
  decision.reviewerReason === undefined &&
  askReason !== undefined
    ? { _tag: "AskOwner", reviewerReason: askReason }
    : decision;

export const settledDecisionOf = Effect.fnUntraced(function* settledDecisionOf(
  decided: DecidedCall
) {
  const { tool, call, turnGate } = decided;
  const source = yield* observedValueSourceOf(
    {
      tool,
      toolCallId: call.toolCallId,
      input: call.input,
      ownerWords: Option.getOrUndefined(turnGate.trust.ownerWords()),
    },
    turnGate.valueSourceLog
  );
  const grantOutcome = yield* grantOutcomeOf(decided);
  if (grantOutcome._tag === "Admitted") {
    return runGranted;
  }
  return withGrantAskReason(
    yield* ungrantedDecisionOf(decided, source),
    grantOutcome.askReason
  );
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
    const decision = await runPromise(
      settledDecisionOf({ tool, call: toolCall, turnGate, callReview })
    );
    if (decision._tag === "Deny" && turnGate.deniedCall !== undefined) {
      await runPromise(
        turnGate.deniedCall({
          toolName: toolCall.toolName,
          toolCallId: toolCall.toolCallId,
          input: toolCall.input,
          callClass: tool.callClassOf(toolCall.input),
          code: decision.code,
        })
      );
    }
    return approvalStatusOfDecision(decision);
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
      toolNamed(tools, toolCall.toolName)?.callClass === "Blocked"
        ? { ...toolCall, input: anyBlockedInput }
        : null
    );
