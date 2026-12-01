import type { TrustLevel } from "../notes/note.ts";
import { makeProposalToolName } from "./proposal-tool-names.ts";
import type { RiskClass, RiskClassified } from "./risk-class.ts";

export interface GatedTool extends RiskClassified {
  readonly marksItsWorkUntrusted: (input: unknown) => boolean;
  readonly refusalWhenUntrustedOf: (input: unknown) => string | undefined;
  readonly hasCodeWrittenInput: boolean;
  readonly outsideDestinationsOf: (input: unknown) => readonly string[];
}

export type ApprovalMode = "AskOwner" | "Propose" | "Unavailable";

export interface GatedCall {
  readonly tool: GatedTool;
  readonly input: unknown;
  readonly trustLevel: TrustLevel;
  readonly sourceConnections: readonly string[];
  readonly approvalMode: ApprovalMode;
}

export type SettledGateDecision =
  | { readonly _tag: "Run" }
  | { readonly _tag: "RunCodeWrittenInput" }
  | { readonly _tag: "RunMarkedUntrusted" }
  | { readonly _tag: "AskOwner"; readonly reviewerReason?: string }
  | { readonly _tag: "Deny"; readonly reason: string };

export type GateDecision =
  | SettledGateDecision
  | { readonly _tag: "AskReviewer" };

export const untappedPaths = [
  "risk_class",
  "code_input",
  "marked_untrusted",
  "auto_review",
] as const;

export type UntappedPath = (typeof untappedPaths)[number];

const untappedPathOfDecision: Readonly<
  Record<GateDecision["_tag"], UntappedPath | undefined>
> = {
  Run: "risk_class",
  RunCodeWrittenInput: "code_input",
  RunMarkedUntrusted: "marked_untrusted",
  AskReviewer: "auto_review",
  AskOwner: undefined,
  Deny: undefined,
};

export const untappedPathOf = ({ _tag }: GateDecision) =>
  untappedPathOfDecision[_tag];

export type ReviewVerdict =
  | { readonly _tag: "Allow" }
  | { readonly _tag: "Ask"; readonly reason?: string }
  | { readonly _tag: "Refuse"; readonly reason: string };

export const blockedCallReason =
  "This tool is blocked, so it did not run. Tell the Owner that you cannot do this.";

export const reviewStoppedReason =
  "A safety check refused several calls in this reply, so code runs no more changes. Do not call a tool again.";

export const reviewAskedChangeWithoutOwnerReason = `This run read text from outside, and it cannot ask the Owner for Approval, so this change did not run. Do not call this tool for it again. When the fix is clear, offer the change with ${makeProposalToolName}. Otherwise, tell the Owner in your message what you would change.`;

export const reviewRefusedChangeWithoutOwnerReason =
  "A safety check refused this change, so it did not run. Do not try it again, and do not offer it. Tell the Owner in your message what you would change.";

export const untrustedCallToAnotherConnectionReason =
  "This run read text from outside, and this call sends data to an outside destination that the text did not come from. This run cannot ask the Owner for Approval, so the call did not run. Do not try it again. Tell the Owner in your message what you would look up.";

const run: SettledGateDecision = { _tag: "Run" };

const runCodeWrittenInput: SettledGateDecision = {
  _tag: "RunCodeWrittenInput",
};

const runMarkedUntrusted: SettledGateDecision = { _tag: "RunMarkedUntrusted" };

const askReviewer: GateDecision = { _tag: "AskReviewer" };

const askOwner = { _tag: "AskOwner" } as const;

const blocked: SettledGateDecision = {
  _tag: "Deny",
  reason: blockedCallReason,
};

const reviewAskedChangeWithoutOwner: SettledGateDecision = {
  _tag: "Deny",
  reason: reviewAskedChangeWithoutOwnerReason,
};

const reviewRefusedChangeWithoutOwner: SettledGateDecision = {
  _tag: "Deny",
  reason: reviewRefusedChangeWithoutOwnerReason,
};

const callToAnotherConnectionWithoutOwner: SettledGateDecision = {
  _tag: "Deny",
  reason: untrustedCallToAnotherConnectionReason,
};

export const sendsUntrustedDataElsewhere = ({
  tool,
  input,
  trustLevel,
  sourceConnections,
}: Pick<GatedCall, "tool" | "input" | "trustLevel" | "sourceConnections">) =>
  trustLevel === "untrusted" &&
  tool
    .outsideDestinationsOf(input)
    .some((destination) => !sourceConnections.includes(destination));

const untrustedChangeDecision = ({
  tool,
  approvalMode,
}: GatedCall): GateDecision =>
  approvalMode !== "AskOwner" && tool.hasCodeWrittenInput
    ? runCodeWrittenInput
    : askReviewer;

const changeDecision = (call: GatedCall): GateDecision => {
  if (call.trustLevel === "owner") {
    return run;
  }
  return call.tool.marksItsWorkUntrusted(call.input)
    ? runMarkedUntrusted
    : untrustedChangeDecision(call);
};

const decisionOfClass: Readonly<
  Record<RiskClass, (call: GatedCall) => GateDecision>
> = {
  read: () => run,
  change: changeDecision,
  needsApproval: () => askOwner,
  blocked: () => blocked,
};

const writesOutside = (
  { tool, input }: Pick<GatedCall, "tool" | "input">,
  riskClass: RiskClass
) =>
  riskClass !== "read" &&
  riskClass !== "blocked" &&
  tool.outsideDestinationsOf(input).length > 0;

const unattendedOutsideWriteDecision = ({
  approvalMode,
}: GatedCall): SettledGateDecision =>
  approvalMode === "Propose" ? askOwner : blocked;

const untrustedRefusalOf = ({
  tool,
  input,
  trustLevel,
}: GatedCall): string | undefined =>
  trustLevel === "untrusted" ? tool.refusalWhenUntrustedOf(input) : undefined;

export const gateDecisionOf = (call: GatedCall): GateDecision => {
  const refusal = untrustedRefusalOf(call);
  if (refusal !== undefined) {
    return { _tag: "Deny", reason: refusal };
  }
  const riskClass = call.tool.riskClassOf(call.input);
  if (call.approvalMode !== "AskOwner" && writesOutside(call, riskClass)) {
    return unattendedOutsideWriteDecision(call);
  }
  if (riskClass !== "blocked" && sendsUntrustedDataElsewhere(call)) {
    return call.approvalMode === "AskOwner"
      ? askOwner
      : callToAnotherConnectionWithoutOwner;
  }
  return decisionOfClass[riskClass](call);
};

type ProposalDecision = Extract<
  SettledGateDecision,
  { readonly _tag: "AskOwner" | "Deny" }
>;

export const proposalDecisionAfterReview = (
  verdict: ReviewVerdict
): ProposalDecision => {
  if (verdict._tag === "Refuse") {
    return { _tag: "Deny", reason: verdict.reason };
  }
  return verdict._tag === "Ask" && verdict.reason !== undefined
    ? { _tag: "AskOwner", reviewerReason: verdict.reason }
    : askOwner;
};

export const decisionAfterReview = (
  verdict: ReviewVerdict,
  approvalMode: ApprovalMode
): SettledGateDecision => {
  if (verdict._tag === "Allow") {
    return run;
  }
  if (approvalMode === "AskOwner") {
    return proposalDecisionAfterReview(verdict);
  }
  return verdict._tag === "Refuse"
    ? reviewRefusedChangeWithoutOwner
    : reviewAskedChangeWithoutOwner;
};
