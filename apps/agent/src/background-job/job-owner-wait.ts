import { Effect, Option } from "effect";

import type { PendingApproval } from "../approval/pending-approval.ts";
import { PendingApprovals } from "../approval/pending-approvals.ts";
import { ContactDetails } from "../contact-details/contact-details.ts";
import { Schedules } from "../schedule/schedules.ts";
import { BackgroundJobs } from "./background-jobs.ts";
import {
  callsOfJob,
  callsOfJobStep,
  waitsForOwner,
} from "./job-call-outcomes.ts";
import type { OwnerWait } from "./run-job-turn.ts";
import { waitsForDetailOf } from "./waits-for-form.ts";

export const waitsAfterStep = Effect.fnUntraced(function* waitsAfterStep(
  jobId: string,
  stepNumber: number
) {
  const { forms, steering } = yield* BackgroundJobs;
  const isFormErrand = (yield* forms.ofJob(jobId)).length > 0;
  if (isFormErrand && (yield* steering.hasNewWords(jobId))) {
    const calls = yield* callsOfJob(jobId, stepNumber);
    return waitsForOwner(calls.filter(({ sendsForm }) => sendsForm));
  }
  const callsOfStep = yield* callsOfJobStep(jobId, stepNumber);
  if (waitsForOwner(callsOfStep.filter(({ startsPart }) => !startsPart))) {
    return true;
  }
  const services = {
    backgroundJobs: yield* BackgroundJobs,
    contactDetails: yield* ContactDetails,
  };
  if (
    (yield* waitsForDetailOf(services, jobId)) ||
    (yield* services.backgroundJobs.formCodes.waitsForCode(jobId))
  ) {
    return true;
  }
  const parts = yield* (yield* BackgroundJobs).parts.ofJob(jobId);
  const running = parts.filter(({ status }) => status === "running");
  const reported = parts.filter(
    ({ reportedInStep }) => reportedInStep !== null
  );
  if (running.length + reported.length < parts.length) {
    return false;
  }
  if (running.length > 0) {
    return true;
  }
  const calls = yield* callsOfJob(jobId, stepNumber);
  return waitsForOwner(calls.filter(({ startsPart }) => startsPart));
});

export const ownerWaitOf = Effect.fnUntraced(function* ownerWaitOf(
  jobId: string,
  stepNumber: number
) {
  const jobs = yield* BackgroundJobs;
  if (!(yield* jobs.isRunning(jobId))) {
    return "Ended" satisfies OwnerWait;
  }
  return (
    (yield* waitsAfterStep(jobId, stepNumber)) ? "Waits" : "Answered"
  ) satisfies OwnerWait;
});

export const wakeJobOf = Effect.fnUntraced(
  function* wakeJobOf({ origin }: Pick<PendingApproval, "origin">) {
    if (origin._tag !== "BackgroundJobRun") {
      return;
    }
    const jobs = yield* BackgroundJobs;
    yield* (yield* Schedules).rearmWithoutFailing;
    yield* jobs.parts.startDue;
    yield* jobs.wake(origin.jobId);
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
