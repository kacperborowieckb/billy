import { Effect, Option } from "effect";

import type { PendingApproval } from "../approval/pending-approval.ts";
import { PendingApprovals } from "../approval/pending-approvals.ts";
import { BackgroundJobs } from "./background-jobs.ts";
import { callsOfJobStep, waitsForOwner } from "./job-call-outcomes.ts";
import type { OwnerWait } from "./run-job-turn.ts";

export const ownerWaitOf = Effect.fnUntraced(function* ownerWaitOf(
  jobId: string,
  stepNumber: number
) {
  const jobs = yield* BackgroundJobs;
  if (!(yield* jobs.isRunning(jobId))) {
    return "Ended" satisfies OwnerWait;
  }
  const calls = yield* callsOfJobStep(jobId, stepNumber);
  return (waitsForOwner(calls) ? "Waits" : "Answered") satisfies OwnerWait;
});

export const wakeJobOf = Effect.fnUntraced(
  function* wakeJobOf({ origin }: Pick<PendingApproval, "origin">) {
    if (origin._tag !== "BackgroundJobRun") {
      return;
    }
    yield* (yield* BackgroundJobs).wake(origin.jobId);
  },
  Effect.catchCause((cause) =>
    Effect.logWarning("The Background Job was not woken after a card", cause)
  )
);

export const answeredJobCard = Effect.fnUntraced(function* answeredJobCard(
  pendingApprovalId: string
) {
  const approval = yield* (yield* PendingApprovals).byId(pendingApprovalId);
  if (
    Option.isNone(approval) ||
    approval.value.origin._tag !== "BackgroundJobRun"
  ) {
    return Option.none<PendingApproval>();
  }
  yield* wakeJobOf(approval.value);
  return approval;
});
