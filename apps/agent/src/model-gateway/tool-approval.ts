import { Effect, Option } from "effect";

import { changesWithoutTap } from "../approval/call-class.ts";
import { codeCheckedCoverOf, grantCoverOf } from "../approval/covered-call.ts";
import type { GrantCover } from "../approval/covered-call.ts";
import { tracedValueSourcesOf } from "../approval/deciding-values.ts";
import type { OwnerAsking } from "../approval/draft-approval.ts";
import type { FrozenVersion } from "../approval/frozen-version.ts";
import type { CallGrant } from "../approval/grant.ts";
import type { CoveringGrant } from "../approval/grants.ts";
import {
  askedForEachLastingChange,
  decisionAfterReview,
  fileTextTapDecision,
  gateDecisionOf,
  reviewStoppedReason,
  runGranted,
  runInOwnerWords,
  runPrivateAddition,
  runsAChangeWithoutTapOf,
  unaskedChangeLimitReason,
} from "../approval/tool-gate.ts";
import type {
  ApprovalMode,
  GateDecision,
  GrantTextVerdict,
  LastingCardVerdict,
  PrivateAdditionVerdict,
  SettledGateDecision,
} from "../approval/tool-gate.ts";
import type { TurnTrust } from "../approval/turn-trust.ts";
import type { ValueSource } from "../approval/value-source.ts";
import type { AgentTool, ToolInputGate } from "./agent-tool.ts";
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
  readonly askOwner?: OwnerAsking;
  readonly runWithoutOwnerWords?: true | undefined;
  readonly eachLastingChangeWaitsForTap?: boolean;
  readonly frozenVersion?: FrozenVersion | undefined;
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
  readonly privateAdditionVerdictOf: (
    call: ReviewedCall
  ) => Effect.Effect<PrivateAdditionVerdict>;
  readonly stopsTurn: () => boolean;
  readonly changeLimitReached: Effect.Effect<boolean>;
  readonly admitUndoableChange: (
    call: ReviewedCall,
    source: ValueSource
  ) => Effect.Effect<Option.Option<string>>;
  readonly outsideChanges: Effect.Effect<ReadonlySet<string>>;
  readonly coveringGrant: (
    call: ReviewedCall,
    grant: CallGrant
  ) => Effect.Effect<Option.Option<CoveringGrant>>;
  readonly admitGrant: (
    toolCallId: string,
    covering: CoveringGrant
  ) => Effect.Effect<void>;
  readonly isGranted: (toolCallId: string) => boolean;
}

export const alwaysAskReview: CallReview = {
  grantTextVerdictOf: () => Effect.succeed({ _tag: "Ask" }),
  lastingCardVerdictOf: () => Effect.succeed({ _tag: "Ask" }),
  privateAdditionVerdictOf: () => Effect.succeed({ _tag: "Ask" }),
  stopsTurn: () => false,
  changeLimitReached: Effect.succeed(false),
  admitUndoableChange: () => Effect.succeedNone,
  outsideChanges: Effect.succeed(new Set<string>()),
  coveringGrant: () => Effect.succeedNone,
  admitGrant: () => Effect.void,
  isGranted: () => false,
};

const stopsChange = (
  tool: AgentTool,
  input: unknown,
  { callReview }: TurnGate
) => callReview?.stopsTurn() === true && changesWithoutTap(tool, input);

const hasReadOutsideText = ({ trust }: TurnGate) =>
  trust.current() === "untrusted";

const runGateOf = (
  tool: AgentTool,
  input: unknown,
  turnGate: TurnGate
): GateDecision =>
  stopsChange(tool, input, turnGate)
    ? { _tag: "Deny", reason: reviewStoppedReason, code: "review_stopped" }
    : gateDecisionOf({
        tool,
        input,
        readOutsideText: hasReadOutsideText(turnGate),
        readOwnOutsideText: turnGate.trust.readOwnOutsideText(),
        sourceConnections: turnGate.trust.sourceConnections(),
        ownAccountsRead: turnGate.trust.ownAccountsRead(),
        mayHoldPrivateText: turnGate.trust.mayHoldPrivateText(),
        isFoundUrl: turnGate.trust.isFoundUrl,
        approvalMode: turnGate.approvalMode,
        ownerWords: Option.getOrUndefined(turnGate.trust.ownerWords()),
        runWithoutOwnerWords: turnGate.runWithoutOwnerWords === true,
      });

const gateOf = (
  tool: AgentTool,
  input: unknown,
  turnGate: TurnGate
): GateDecision => {
  const decision = runGateOf(tool, input, turnGate);
  return turnGate.eachLastingChangeWaitsForTap === true
    ? askedForEachLastingChange({ tool, input }, decision)
    : decision;
};

const outsideFrozenVersionOf = (
  { frozenVersion }: TurnGate,
  call: { readonly toolName: string; readonly input: unknown }
): Extract<SettledGateDecision, { readonly _tag: "Deny" }> | undefined => {
  const reason = frozenVersion?.refusalOf(call);
  return reason === undefined
    ? undefined
    : { _tag: "Deny", reason, code: "outside_manifest" };
};

export const toolInputGateOf =
  (
    { tool, toolName }: { readonly tool: AgentTool; readonly toolName: string },
    turnGate: TurnGate
  ): ToolInputGate =>
  (input, toolCallId) => {
    const outside = outsideFrozenVersionOf(turnGate, { toolName, input });
    if (outside !== undefined) {
      return outside;
    }
    if (
      toolCallId !== undefined &&
      turnGate.callReview?.isGranted(toolCallId) === true
    ) {
      return runGranted;
    }
    return gateOf(tool, input, turnGate);
  };

const runsAChange = (tool: AgentTool, input: unknown, decision: GateDecision) =>
  decision._tag !== "Deny" &&
  decision._tag !== "AskOwner" &&
  decision._tag !== "AskReviewer" &&
  decision._tag !== "RunFollowUp" &&
  decision._tag !== "RunInOwnerWords" &&
  decision._tag !== "RunPrivateAddition" &&
  decision._tag !== "CheckOwnerAsked" &&
  changesWithoutTap(tool, input);

const ownerWordsDecisionOf = (
  {
    tool,
    call: { input },
    turnGate,
  }: Pick<DecidedCall, "tool" | "call" | "turnGate">,
  ownerWords: string
) =>
  (
    tool.ownerValuesNeededOf(input, {
      readOutsideText: hasReadOutsideText(turnGate),
    }) ?? Effect.succeed([])
  ).pipe(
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
  covering: CoveringGrant
): Effect.Effect<GrantOutcome> =>
  callReview
    .admitGrant(call.toolCallId, covering)
    .pipe(Effect.as<GrantOutcome>({ _tag: "Admitted" }));

const coverOf = (
  { call, turnGate }: Pick<DecidedCall, "call" | "turnGate">,
  grant: CallGrant,
  decidingValuesOf: NonNullable<AgentTool["decidingValuesOf"]>
): Effect.Effect<GrantCover> => {
  const decidingValues = decidingValuesOf(call.input);
  if (turnGate.runWithoutOwnerWords === true) {
    return codeCheckedCoverOf(
      decidingValues,
      grant,
      turnGate.frozenVersion?.heldArgumentsOf(call) ?? new Set<string>()
    );
  }
  const ownerWords = Option.getOrUndefined(turnGate.trust.ownerWords());
  return ownerWords === undefined || turnGate.approvalMode !== "AskOwner"
    ? Effect.succeed("NotCovered")
    : grantCoverOf(decidingValues, grant, ownerWords);
};

const grantOutcomeOf = Effect.fnUntraced(function* grantOutcomeOf(
  decided: DecidedCall
) {
  const { tool, call, turnGate, callReview } = decided;
  const grant = tool.grantOf(call.input);
  const { decidingValuesOf } = tool;
  if (
    grant === undefined ||
    decidingValuesOf === undefined ||
    turnGate.trust.gotUntrustedFileText() ||
    callReview.stopsTurn()
  ) {
    return notAdmitted;
  }
  const cover = yield* coverOf(decided, grant, decidingValuesOf);
  if (cover === "NotCovered") {
    return notAdmitted;
  }
  const covering = yield* callReview.coveringGrant(call, grant);
  if (Option.isNone(covering)) {
    return notAdmitted;
  }
  if (cover === "Covered") {
    return yield* admitted(decided, covering.value);
  }
  const verdict = yield* callReview.grantTextVerdictOf(call);
  if (verdict._tag === "Allow") {
    return yield* admitted(decided, covering.value);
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

const changeLimitDecisionOf = ({
  runWithoutOwnerWords,
  approvalMode,
}: TurnGate): SettledGateDecision =>
  runWithoutOwnerWords === true && approvalMode !== "Unavailable"
    ? { _tag: "AskOwner" }
    : {
        _tag: "Deny",
        reason: unaskedChangeLimitReason,
        code: "change_limit",
      };

const askAfterReview = (reason: string | undefined): SettledGateDecision =>
  reason === undefined
    ? { _tag: "AskOwner" }
    : { _tag: "AskOwner", reviewerReason: reason };

const admittedDecisionOf = (
  { call, callReview }: DecidedCall,
  source: ValueSource,
  decision: SettledGateDecision
) =>
  callReview.admitUndoableChange(call, source).pipe(
    Effect.map(
      Option.match({
        onNone: () => decision,
        onSome: (reason): SettledGateDecision => ({
          _tag: "Deny",
          reason,
          code: "operator_secret",
        }),
      })
    )
  );

const ungrantedDecisionOf = Effect.fnUntraced(function* ungrantedDecisionOf(
  decided: DecidedCall,
  source: ValueSource
) {
  const { tool, call, turnGate, callReview } = decided;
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
    return changeLimitDecisionOf(turnGate);
  }
  if (decision._tag === "CheckOwnerWords") {
    return yield* ownerWordsDecisionOf(
      { tool, call, turnGate },
      decision.ownerWords
    );
  }
  if (decision._tag === "AskReviewer") {
    return decisionAfterReview(yield* callReview.lastingCardVerdictOf(call));
  }
  if (decision._tag === "CheckOwnerAsked") {
    const verdict = yield* callReview.privateAdditionVerdictOf(call);
    return verdict._tag === "Allow"
      ? yield* admittedDecisionOf(decided, "OwnerWords", runPrivateAddition)
      : askAfterReview(verdict.reason);
  }
  if (decision._tag === "RunPrivateAddition") {
    return yield* admittedDecisionOf(decided, "OwnerWords", decision);
  }
  return decision._tag === "RunUndoableChange"
    ? yield* admittedDecisionOf(decided, source, decision)
    : decision;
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
  const outside = outsideFrozenVersionOf(turnGate, call);
  if (outside !== undefined) {
    return outside;
  }
  const observedSource = yield* observedValueSourceOf(
    {
      tool,
      toolCallId: call.toolCallId,
      input: call.input,
      ownerWords: Option.getOrUndefined(turnGate.trust.ownerWords()),
    },
    turnGate.valueSourceLog
  );
  const source: ValueSource =
    turnGate.runWithoutOwnerWords === true ? "Outside" : observedSource;
  const grantOutcome = yield* grantOutcomeOf(decided);
  if (grantOutcome._tag === "Admitted") {
    return runGranted;
  }
  return withGrantAskReason(
    yield* ungrantedDecisionOf(decided, source),
    grantOutcome.askReason
  );
});
