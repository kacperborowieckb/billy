import { Option } from "effect";
import type { Effect } from "effect";

import { textFoundInWords } from "../routine/owner-words.ts";
import type { DenyCode } from "../tracing/friction-values.ts";
import { browseGoalNotOwnerWordsReason } from "./browse-request.ts";
import type { BrowseRequest } from "./browse-request.ts";
import type { CallClass, CallClassified } from "./call-class.ts";
import type { DecidingArguments } from "./deciding-values.ts";
import {
  reachesOnlyOwnAccountsAfterAnotherSource,
  readOnlyThePublicWeb,
  sendsOutsideTextElsewhere,
} from "./outside-destinations.ts";
import { makeProposalToolName } from "./proposal-tool-names.ts";
import { holdsTextOutsideOwnerWords } from "./standing-instruction.ts";
import type { StandingInstruction } from "./standing-instruction.ts";

export interface ReadUrl {
  readonly url: string;
  readonly asksWhenNotFound: boolean;
}

export interface GatedTool extends CallClassified {
  readonly outsideDestinationsOf: (input: unknown) => readonly string[];
  readonly sendsOnlyBoundedValues: (input: unknown) => boolean;
  readonly isPrivateAddition: (input: unknown) => boolean;
  readonly readUrlOf: (input: unknown) => ReadUrl | undefined;
  readonly browseRequestOf?: (input: unknown) => BrowseRequest | undefined;
  readonly storesStandingInstruction: (
    input: unknown
  ) => StandingInstruction | undefined;
  readonly followUpOf: (input: unknown) => Option.Option<FollowUpCall>;
  readonly ownerTurnOnly?: true;
  readonly ownerValuesNeededOf: (
    input: unknown,
    run: RunOfOwnerValues
  ) => Effect.Effect<DecidingArguments, unknown> | undefined;
}

export interface RunOfOwnerValues {
  readonly readOutsideText: boolean;
}

export interface FollowUpCall {
  readonly focus: string | undefined;
  readonly openLoopCount: number;
}

export type FocusOutcome =
  | { readonly _tag: "NoFocus" }
  | { readonly _tag: "FocusKept" }
  | { readonly _tag: "FocusDropped"; readonly reason: string };

export type ApprovalMode = "AskOwner" | "Propose" | "Unavailable";

export interface GatedCall {
  readonly tool: GatedTool;
  readonly input: unknown;
  readonly readOutsideText: boolean;
  readonly sourceConnections: readonly string[];
  readonly ownAccountsRead: readonly string[];
  readonly isFoundUrl: (url: string) => boolean;
  readonly approvalMode: ApprovalMode;
  readonly ownerWords?: string | undefined;
  readonly runWithoutOwnerWords?: boolean;
}

export type SettledGateDecision =
  | { readonly _tag: "Run" }
  | { readonly _tag: "RunInOwnerWords"; readonly ownerWords?: string }
  | { readonly _tag: "RunBoundedRead" }
  | { readonly _tag: "RunOwnAccountRead" }
  | { readonly _tag: "RunFoundUrl" }
  | { readonly _tag: "RunGranted" }
  | { readonly _tag: "RunUndoableChange"; readonly ownerWords?: string }
  | { readonly _tag: "RunPrivateAddition" }
  | { readonly _tag: "RunFollowUp"; readonly focus: FocusOutcome }
  | { readonly _tag: "AskOwner"; readonly reviewerReason?: string }
  | {
      readonly _tag: "Deny";
      readonly reason: string;
      readonly code: DenyCode;
    };

export type GateDecision =
  | SettledGateDecision
  | { readonly _tag: "AskReviewer" }
  | { readonly _tag: "CheckOwnerAsked" }
  | { readonly _tag: "CheckOwnerWords"; readonly ownerWords: string };

export type GrantTextVerdict =
  | { readonly _tag: "Allow" }
  | { readonly _tag: "Ask"; readonly reason?: string };

export type PrivateAdditionVerdict = GrantTextVerdict;

export type LastingCardVerdict =
  | { readonly _tag: "Ask" }
  | { readonly _tag: "Refuse"; readonly reason: string };

export const blockedCallReason =
  "This tool is blocked, so it did not run. Tell the Owner that you cannot do this.";

export const reviewStoppedReason =
  "A safety check refused several calls in this reply, so code runs no more changes. Do not call a tool again.";

export const unaskedChangeLimitReason = `This run reached its limit of changes that the Owner did not ask for, so code runs no more changes in it, and this change did not run. Do not call this tool for it again. When the fix is clear, offer the change with ${makeProposalToolName}. Otherwise, tell the Owner in your message what you would change.`;

export const operatorSecretChangeReason =
  "This call holds a secret of the Operator, so it did not run. Tell the Owner that you could not do it.";

export const ownerTurnOnlyReason =
  "This tool works only in a reply to a message that the Owner wrote in this chat. It did not run. Do not call it again in this run.";

export const changeWithoutOwnerWordsReason =
  "This run has no words of the Owner for this change, so it waits for the Owner's tap. This run cannot ask the Owner, so the change did not run. Do not call this tool for it again. Tell the Owner in your message what you would change.";

export const lastingChangeWithoutOwnerReason =
  "This change cannot be undone, so it waits for the Owner's tap. This run cannot ask the Owner, so the change did not run. Do not call this tool for it again. Tell the Owner in your message what you would change.";

export const untrustedCallToAnotherConnectionReason =
  "This run read text from outside, and this call sends data to an outside destination that the text did not come from. This run cannot ask the Owner for Approval, so the call did not run. Do not try it again. Tell the Owner in your message what you would look up.";

export const outsideStandingInstructionReason = `Code stores a Standing Instruction only in the words that the Owner typed in the message of this run. The text of this call is not in those words, so it did not run. When that message holds what to store, call this tool again with exactly those words. Otherwise, do not call it again for this text, do not offer it with ${makeProposalToolName}, and tell the Owner that they can send the words in a new message.`;

const run: SettledGateDecision = { _tag: "Run" };

export const runGranted: SettledGateDecision = { _tag: "RunGranted" };

export const runInOwnerWords: SettledGateDecision = { _tag: "RunInOwnerWords" };

const runUndoableChange = ({
  ownerWords,
}: Pick<GatedCall, "ownerWords">): SettledGateDecision =>
  ownerWords === undefined
    ? { _tag: "RunUndoableChange" }
    : { _tag: "RunUndoableChange", ownerWords };

const runBoundedRead: SettledGateDecision = { _tag: "RunBoundedRead" };

const runOwnAccountRead: SettledGateDecision = { _tag: "RunOwnAccountRead" };

export const runPrivateAddition: SettledGateDecision = {
  _tag: "RunPrivateAddition",
};

const checkOwnerAsked: GateDecision = { _tag: "CheckOwnerAsked" };

const askReviewer: GateDecision = { _tag: "AskReviewer" };

export const runFollowUp = (focus: FocusOutcome): SettledGateDecision => ({
  _tag: "RunFollowUp",
  focus,
});

export const focusNotStoredBecause = (reason: string): FocusOutcome => ({
  _tag: "FocusDropped",
  reason,
});

export const focusOutsideOwnerWordsReason =
  "The Focus was not stored, because the words that the Owner typed in the message of this run do not hold it. The follow-up is set with its fixed text alone. Do not set it again, and do not tell the Owner that it holds the Focus.";

const followUpDecision = (
  { focus }: FollowUpCall,
  ownerWords: string | undefined
): GateDecision => {
  if (focus === undefined) {
    return runFollowUp({ _tag: "NoFocus" });
  }
  return ownerWords !== undefined && textFoundInWords(focus, ownerWords)
    ? runFollowUp({ _tag: "FocusKept" })
    : runFollowUp(focusNotStoredBecause(focusOutsideOwnerWordsReason));
};

const askOwner = { _tag: "AskOwner" } as const;

const blocked: SettledGateDecision = {
  _tag: "Deny",
  reason: blockedCallReason,
  code: "blocked_tool",
};

const notInOwnerTurn: SettledGateDecision = {
  _tag: "Deny",
  reason: ownerTurnOnlyReason,
  code: "owner_turn_only",
};

const changeWithoutOwnerWords: SettledGateDecision = {
  _tag: "Deny",
  reason: changeWithoutOwnerWordsReason,
  code: "review_asked_without_owner",
};

const outsideStandingInstruction: SettledGateDecision = {
  _tag: "Deny",
  reason: outsideStandingInstructionReason,
  code: "outside_instruction",
};

const lastingChangeWithoutOwner: SettledGateDecision = {
  _tag: "Deny",
  reason: lastingChangeWithoutOwnerReason,
  code: "review_asked_without_owner",
};

const ownerWordsNeededDecision = ({
  ownerWords,
  approvalMode,
}: GatedCall): GateDecision => {
  if (ownerWords !== undefined) {
    return { _tag: "CheckOwnerWords", ownerWords };
  }
  return approvalMode === "Unavailable" ? changeWithoutOwnerWords : askOwner;
};

const callToAnotherConnectionWithoutOwner: SettledGateDecision = {
  _tag: "Deny",
  reason: untrustedCallToAnotherConnectionReason,
  code: "other_connection",
};

const isOwnersPrivateAddition = ({
  tool,
  input,
  ownerWords,
}: Pick<GatedCall, "tool" | "input" | "ownerWords">) =>
  ownerWords !== undefined && tool.isPrivateAddition(input);

const lastingChangeDecision = (call: GatedCall): GateDecision => {
  const { approvalMode, readOutsideText } = call;
  if (approvalMode === "AskOwner") {
    if (isOwnersPrivateAddition(call)) {
      return readOutsideText ? checkOwnerAsked : runPrivateAddition;
    }
    return askReviewer;
  }
  return approvalMode === "Propose" ? askOwner : lastingChangeWithoutOwner;
};

const changeDecision = (call: GatedCall): GateDecision => {
  const { tool, input, ownerWords, readOutsideText } = call;
  const followUp = tool.followUpOf(input);
  if (Option.isSome(followUp)) {
    return followUpDecision(followUp.value, ownerWords);
  }
  if (tool.ownerValuesNeededOf(input, { readOutsideText }) !== undefined) {
    return ownerWordsNeededDecision(call);
  }
  if (
    holdsTextOutsideOwnerWords(
      tool.storesStandingInstruction(input),
      ownerWords
    )
  ) {
    return outsideStandingInstruction;
  }
  return tool.callClassOf(input) === "Undoable"
    ? runUndoableChange(call)
    : lastingChangeDecision(call);
};

const writeCallDecision = (call: GatedCall): GateDecision => {
  const tap = call.tool.ownerTapOf(call.input);
  if (tap === "InTheRun") {
    return run;
  }
  return tap === "BeforeEveryRun" ? askOwner : changeDecision(call);
};

const decisionOfClass: Readonly<
  Record<CallClass, (call: GatedCall) => GateDecision>
> = {
  Read: () => run,
  Undoable: writeCallDecision,
  Lasting: writeCallDecision,
  AlwaysAsk: writeCallDecision,
  Blocked: () => blocked,
};

const writesOutside = (
  { tool, input }: Pick<GatedCall, "tool" | "input">,
  callClass: CallClass
) =>
  callClass !== "Read" &&
  callClass !== "Blocked" &&
  tool.outsideDestinationsOf(input).length > 0;

const unattendedOutsideWriteDecision = (
  call: GatedCall,
  callClass: CallClass
): GateDecision => {
  if (call.approvalMode !== "Propose") {
    return blocked;
  }
  return call.runWithoutOwnerWords === true &&
    callClass === "Undoable" &&
    !sendsOutsideTextElsewhere(call)
    ? writeCallDecision(call)
    : askOwner;
};

const untrustedDataElsewhereDecision = (
  call: GatedCall,
  callClass: CallClass
): GateDecision => {
  if (callClass === "Read" && call.tool.sendsOnlyBoundedValues(call.input)) {
    return runBoundedRead;
  }
  if (callClass === "Read" && reachesOnlyOwnAccountsAfterAnotherSource(call)) {
    return runOwnAccountRead;
  }
  if (call.approvalMode !== "AskOwner") {
    return callToAnotherConnectionWithoutOwner;
  }
  return isOwnersPrivateAddition(call) ? checkOwnerAsked : askOwner;
};

export const urlNotFoundWithoutOwnerReason =
  "This run read text from outside, and this URL is not in the words of the Owner or in a search or page result of this run. A URL that you write can carry data, so this read waits for the Owner's tap. This run cannot ask the Owner, so the page was not read. Do not try it again. Tell the Owner in your message which page you would read.";

const runFoundUrl: SettledGateDecision = { _tag: "RunFoundUrl" };

const urlNotFoundWithoutOwner: SettledGateDecision = {
  _tag: "Deny",
  reason: urlNotFoundWithoutOwnerReason,
  code: "url_not_found",
};

const readUrlDecisionOf = (
  { tool, input, readOutsideText, isFoundUrl, approvalMode }: GatedCall,
  callClass: CallClass
): SettledGateDecision | undefined => {
  const readUrl = callClass === "Read" ? tool.readUrlOf(input) : undefined;
  if (!readOutsideText || readUrl === undefined) {
    return undefined;
  }
  if (isFoundUrl(readUrl.url)) {
    return runFoundUrl;
  }
  return readUrl.asksWhenNotFound && approvalMode === "AskOwner"
    ? askOwner
    : urlNotFoundWithoutOwner;
};

const browseGoalNotOwnerWords: SettledGateDecision = {
  _tag: "Deny",
  reason: browseGoalNotOwnerWordsReason,
  code: "outside_instruction",
};

const browseDecisionOf = (
  call: GatedCall,
  callClass: CallClass
): SettledGateDecision | undefined => {
  const request =
    callClass === "Read" ? call.tool.browseRequestOf?.(call.input) : undefined;
  if (!call.readOutsideText || request === undefined) {
    return undefined;
  }
  if (!readOnlyThePublicWeb(call)) {
    return callToAnotherConnectionWithoutOwner;
  }
  if (!request.urlsToFind.every(call.isFoundUrl)) {
    return urlNotFoundWithoutOwner;
  }
  return request.goalIsOwnerWords ? runFoundUrl : browseGoalNotOwnerWords;
};

const outsideOwnerTurn = ({ tool, ownerWords, approvalMode }: GatedCall) =>
  tool.ownerTurnOnly === true &&
  (ownerWords === undefined || approvalMode !== "AskOwner");

export const gateDecisionOf = (call: GatedCall): GateDecision => {
  if (outsideOwnerTurn(call)) {
    return notInOwnerTurn;
  }
  const callClass = call.tool.callClassOf(call.input);
  if (call.approvalMode !== "AskOwner" && writesOutside(call, callClass)) {
    return unattendedOutsideWriteDecision(call, callClass);
  }
  const readUrlDecision =
    browseDecisionOf(call, callClass) ?? readUrlDecisionOf(call, callClass);
  if (readUrlDecision !== undefined) {
    return readUrlDecision;
  }
  if (callClass !== "Blocked" && sendsOutsideTextElsewhere(call)) {
    return untrustedDataElsewhereDecision(call, callClass);
  }
  return decisionOfClass[callClass](call);
};

export const standingInstructionWithoutTapReason =
  "This run has no words of the Owner, and a tap cannot give the words of a Standing Instruction, such as the prompt of a Scheduled Task or a follow-up. This call did not run and does not wait. Do not call it again. Say in your result what you would set up.";

const standingInstructionWithoutTap: SettledGateDecision = {
  _tag: "Deny",
  reason: standingInstructionWithoutTapReason,
  code: "outside_instruction",
};

export const askedForEachLastingChange = (
  { tool, input }: Pick<GatedCall, "tool" | "input">,
  decision: GateDecision
): GateDecision => {
  if (tool.storesStandingInstruction(input) !== undefined) {
    return standingInstructionWithoutTap;
  }
  const callClass = tool.callClassOf(input);
  if (
    callClass === "Read" ||
    callClass === "Blocked" ||
    decision._tag === "Deny" ||
    decision._tag === "AskOwner" ||
    decision._tag === "RunUndoableChange"
  ) {
    return decision;
  }
  return askOwner;
};

export const fileTextChangeReason =
  "This run read the text of a File that other people may have written, so this change waits for the Owner's tap. This run cannot ask the Owner, so the change did not run. Do not call this tool for it again. Tell the Owner in your message what you would change.";

const decisionsThatAlreadyWait: ReadonlySet<GateDecision["_tag"]> = new Set([
  "Deny",
  "AskOwner",
  "AskReviewer",
]);

export const runsAChangeWithoutTapOf = (
  { tool, input }: Pick<GatedCall, "tool" | "input">,
  decision: GateDecision
) => {
  const callClass = tool.callClassOf(input);
  return (
    callClass !== "Read" &&
    callClass !== "Blocked" &&
    tool.ownerTapOf(input) !== "InTheRun" &&
    !decisionsThatAlreadyWait.has(decision._tag)
  );
};

export const fileTextTapDecision = (
  approvalMode: ApprovalMode
): SettledGateDecision =>
  approvalMode === "Unavailable"
    ? {
        _tag: "Deny",
        reason: fileTextChangeReason,
        code: "review_asked_without_owner",
      }
    : askOwner;

type ReviewedDecision = Extract<
  SettledGateDecision,
  { readonly _tag: "AskOwner" | "Deny" }
>;

export const decisionAfterReview = (
  verdict: LastingCardVerdict
): ReviewedDecision =>
  verdict._tag === "Refuse"
    ? { _tag: "Deny", reason: verdict.reason, code: "review_refused" }
    : askOwner;
