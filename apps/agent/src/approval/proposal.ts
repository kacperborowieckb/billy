import type { ShownBatchLine } from "@repo/contracts/transcript";
import { Schema } from "effect";

import type { ProposalActionState } from "../personal-agent/storage-values.ts";
import { storedCallNameOf } from "../settings/settings-names.ts";
import { quoted, shownSummaryOf } from "./approval-summary.ts";
import { callClasses } from "./call-class.ts";
import { connectionGroupsOf, connectionIdOf } from "./connection-lines.ts";
import {
  isPendingApprovalId,
  pendingApprovalIdLength,
} from "./pending-approval-id.ts";

export const maxChoicesPerProposal = 5;

export const maxActionsPerChoice = 10;

export const maxChoiceNameCharacters = 32;

export const maxCallsPerBatch = 10;

export const batchChoiceName = "Batch";

export const ProposedActionSchema = Schema.Struct({
  toolName: Schema.String,
  frozenInput: Schema.Unknown,
  summary: Schema.String,
  shortLine: Schema.optionalKey(Schema.String),
  ownerSummary: Schema.optionalKey(Schema.String),
  expectedFingerprint: Schema.optionalKey(Schema.String),
  targetFingerprint: Schema.optionalKey(Schema.String),
  contentFingerprint: Schema.optionalKey(Schema.String),
  callClass: Schema.optionalKey(Schema.Literals(callClasses)),
  reviewerReason: Schema.optionalKey(Schema.String),
  quick: Schema.Boolean,
});

export type ProposedAction = typeof ProposedActionSchema.Type;

const ChoiceRepliesSchema = Schema.Struct({
  executed: Schema.String,
  failed: Schema.String,
  unconfirmed: Schema.String,
});

export type ChoiceReplies = typeof ChoiceRepliesSchema.Type;

export const ProposalChoiceSchema = Schema.Struct({
  name: Schema.String,
  actions: Schema.Array(ProposedActionSchema),
  replies: Schema.optionalKey(ChoiceRepliesSchema),
});

export type ProposalChoice = typeof ProposalChoiceSchema.Type;

export const ProposalOfferSchema = Schema.Struct({
  cardText: Schema.optionalKey(Schema.String),
  choices: Schema.Array(ProposalChoiceSchema),
});

export type ProposalOffer = typeof ProposalOfferSchema.Type;

export const encodeProposalOffer = Schema.encodeSync(
  Schema.fromJsonString(ProposalOfferSchema)
);

export const actionsOfOffer = ({ choices }: ProposalOffer) =>
  choices.flatMap(({ actions }) => actions);

export const toolNamesOfOffer = (offer: ProposalOffer) =>
  actionsOfOffer(offer).map(({ toolName }) => toolName);

export const callNamesOfOffer = (offer: ProposalOffer) =>
  actionsOfOffer(offer).map(storedCallNameOf);

export const isQuickOffer = (offer: ProposalOffer) =>
  actionsOfOffer(offer).every(({ quick }) => quick);

const noActionLine = "Nothing runs";

export type ShownActionState = ProposalActionState | "not_run" | "skipped";

export interface ProposalRun {
  readonly choiceIndex: number;
  readonly actionStates: readonly ShownActionState[];
}

const actionStateLabels: Readonly<Record<ShownActionState, string>> = {
  started: "Not confirmed",
  executed: "Done",
  failed: "Failed",
  unconfirmed: "Not confirmed",
  asked: "The service asks",
  not_run: "Did not run",
  skipped: "Skipped",
};

const labelledLineOf = (line: string, state: ShownActionState | undefined) =>
  state === undefined ? line : `${actionStateLabels[state]}: ${line}`;

const shownCallsOf = (actions: readonly ProposedAction[]) =>
  actions.map((action) => ({
    connectionId: connectionIdOf(action),
    line: shownSummaryOf(action).summary,
  }));

const shownActionEntriesOf = (
  actions: readonly ProposedAction[],
  states: readonly ShownActionState[],
  lineOf: (labelled: string, actionIndex: number) => string
) => {
  let actionIndex = 0;
  return connectionGroupsOf(shownCallsOf(actions)).flatMap(
    ({ header, lines }) =>
      lines.map((line, groupIndex): ShownBatchLine => {
        const index = actionIndex;
        actionIndex += 1;
        const text = lineOf(labelledLineOf(line, states[index]), index);
        return groupIndex === 0 && header !== undefined
          ? { header, text }
          : { text };
      })
  );
};

const joinedLinesOf = (entries: readonly ShownBatchLine[]) =>
  entries.flatMap(({ header, text }) =>
    header === undefined ? [text] : [header, text]
  );

export const shownProposalLinesOf = (
  { choices }: ProposalOffer,
  run?: ProposalRun
) =>
  choices
    .flatMap(({ name, actions }, choiceIndex) => [
      `${name}:`,
      ...(actions.length === 0
        ? [`- ${noActionLine}`]
        : joinedLinesOf(
            shownActionEntriesOf(
              actions,
              run?.choiceIndex === choiceIndex ? run.actionStates : [],
              (line) => `- ${line}`
            )
          )),
    ])
    .join("\n");

export const batchOfCalls = (
  calls: readonly ProposedAction[]
): ProposalOffer => ({
  choices: [{ name: batchChoiceName, actions: calls }],
});

export const callsOfBatch = ({ choices }: ProposalOffer) =>
  choices[0]?.actions ?? [];

export const shownBatchLinesOf = (offer: ProposalOffer, run?: ProposalRun) =>
  shownActionEntriesOf(
    callsOfBatch(offer),
    run?.actionStates ?? [],
    (line, callIndex) => `${callIndex + 1}. ${line}`
  );

export const shownBatchSummaryOf = (batchLines: readonly ShownBatchLine[]) =>
  joinedLinesOf(batchLines).join("\n");

export const batchSummaryLinesOf = (offer: ProposalOffer, run?: ProposalRun) =>
  callsOfBatch(offer).map((call, callIndex) => {
    const state = run?.actionStates[callIndex];
    return `${callIndex + 1}. ${state === undefined ? "" : `${actionStateLabels[state]}: `}${call.summary}`;
  });

export const batchIdentitiesOf = (
  pendingApprovalId: string,
  offer: ProposalOffer,
  run?: ProposalRun
) =>
  callsOfBatch(offer)
    .map((call, callIndex) => {
      const state = run?.actionStates[callIndex];
      return `${actionCallIdOf(pendingApprovalId, callIndex)} (${storedCallNameOf(call)})${state === undefined ? "" : ` ${actionStateLabels[state].toLowerCase()}`}`;
    })
    .join(", ");

export const batchSummaryOf = (offer: ProposalOffer) =>
  batchSummaryLinesOf(offer).join("; ");

export const actionsInState = (
  { choices }: ProposalOffer,
  { choiceIndex, actionStates }: ProposalRun,
  state: ShownActionState
) =>
  (choices[choiceIndex]?.actions ?? []).filter(
    (_, actionIndex) => actionStates[actionIndex] === state
  );

export const proposalSummaryOf = ({ choices }: ProposalOffer) =>
  choices
    .map(({ name, actions }) => {
      const summaries =
        actions.length === 0
          ? ["no action"]
          : actions.map(({ summary }) => summary);
      return `${quoted(name)} (${summaries.join("; ")})`;
    })
    .join(", ");

const callIdSeparator = ".";

export const actionCallIdOf = (
  pendingApprovalId: string,
  actionIndex: number
) => `${pendingApprovalId}${callIdSeparator}${actionIndex}`;

export const pendingApprovalIdOfCallId = (callId: string) => {
  const id = callId.slice(0, pendingApprovalIdLength);
  return isPendingApprovalId(id) &&
    callId.charAt(pendingApprovalIdLength) === callIdSeparator
    ? id
    : callId;
};

export const isTappedCallId = (callId: string) =>
  isPendingApprovalId(pendingApprovalIdOfCallId(callId));
