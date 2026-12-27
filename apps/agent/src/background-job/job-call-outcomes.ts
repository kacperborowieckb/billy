import { Effect } from "effect";

import {
  holdsStoredActions,
  selectedChoiceOf,
} from "../approval/pending-approval.ts";
import type { PendingApproval } from "../approval/pending-approval.ts";
import { PendingApprovals } from "../approval/pending-approvals.ts";
import { ProposalActionRuns } from "../approval/proposal-action-runs.ts";
import type { ShownActionState } from "../approval/proposal.ts";
import { offerFormToolName } from "../form-send/form-tool-names.ts";
import { startPartToolName } from "../job-part/part-values.ts";
import type { PendingApprovalState } from "../personal-agent/storage-values.ts";
import { jobTurnEventIdOf } from "./job-turn-event-id.ts";

export const jobCallOutcomes = [
  "started",
  "done",
  "failed",
  "not confirmed",
  "the service asks",
  "did not run",
  "rejected",
  "expired",
  "cancelled",
  "waits for the Owner",
] as const;

export type JobCallOutcome = (typeof jobCallOutcomes)[number];

export interface JobCall {
  readonly stepNumber: number;
  readonly summary: string;
  readonly outcome: JobCallOutcome;
  readonly startsPart: boolean;
  readonly sendsForm: boolean;
}

const outcomeOfApprovalState: Readonly<
  Record<PendingApprovalState, JobCallOutcome>
> = {
  draft: "waits for the Owner",
  pending: "waits for the Owner",
  approved: "waits for the Owner",
  rejected: "rejected",
  expired: "expired",
  executed: "done",
  failed: "failed",
  unconfirmed: "not confirmed",
  asked: "the service asks",
  withdrawn: "cancelled",
};

const outcomeOfActionState: Readonly<Record<ShownActionState, JobCallOutcome>> =
  {
    started: "not confirmed",
    executed: "done",
    failed: "failed",
    unconfirmed: "not confirmed",
    asked: "the service asks",
    not_run: "did not run",
    skipped: "rejected",
  };

const callsOfApproval = Effect.fnUntraced(function* callsOfApproval(
  stepNumber: number,
  approval: PendingApproval
) {
  if (!holdsStoredActions(approval)) {
    const startsPart = approval.toolName === startPartToolName;
    return [
      {
        stepNumber,
        summary: approval.summary,
        outcome:
          startsPart && approval.state === "executed"
            ? "started"
            : outcomeOfApprovalState[approval.state],
        startsPart,
        sendsForm: false,
      },
    ];
  }
  const selected = selectedChoiceOf(approval);
  const offered =
    selected === undefined || selected.actions.length === 0
      ? approval.proposal.choices[0]
      : selected;
  const run = yield* (yield* ProposalActionRuns).endedRunOf(approval);
  return (offered?.actions ?? []).map(
    ({ summary, toolName }, actionIndex): JobCall => ({
      stepNumber,
      summary,
      startsPart: false,
      sendsForm: toolName === offerFormToolName,
      outcome:
        run?.actionStates[actionIndex] === undefined
          ? outcomeOfApprovalState[approval.state]
          : outcomeOfActionState[run.actionStates[actionIndex]],
    })
  );
});

export const callsOfJobStep = Effect.fnUntraced(function* callsOfJobStep(
  jobId: string,
  stepNumber: number
) {
  const pendingApprovals = yield* PendingApprovals;
  const approvals = yield* pendingApprovals.forTurn(
    jobTurnEventIdOf(jobId, stepNumber)
  );
  const calls = yield* Effect.forEach(approvals, (approval) =>
    callsOfApproval(stepNumber, approval)
  );
  return calls.flat();
});

export const callsOfJob = Effect.fnUntraced(function* callsOfJob(
  jobId: string,
  stepsDone: number
) {
  const steps = Array.from({ length: stepsDone }, (_, index) => index + 1);
  const calls = yield* Effect.forEach(steps, (stepNumber) =>
    callsOfJobStep(jobId, stepNumber)
  );
  return calls.flat();
});

export const waitsForOwner = (calls: readonly JobCall[]) =>
  calls.some(({ outcome }) => outcome === "waits for the Owner");

export const callsWithoutForms = (calls: readonly JobCall[]) =>
  calls.filter(({ sendsForm }) => !sendsForm);

export const callOutcomeLine = ({ stepNumber, summary, outcome }: JobCall) =>
  `- step ${stepNumber}: ${summary}: ${outcome}`;

export const expiredCallsText = (calls: readonly JobCall[]) => {
  const expired = callsWithoutForms(calls).filter(
    ({ outcome }) => outcome === "expired"
  );
  return expired.length === 0
    ? undefined
    : [
        "Not done, because the card expired before you answered:",
        ...expired.map(({ summary }) => `- ${summary}`),
      ].join("\n");
};
