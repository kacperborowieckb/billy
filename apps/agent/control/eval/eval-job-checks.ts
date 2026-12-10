import { Schema } from "effect";

import { NonEmptyString } from "../../eval/eval-contract.ts";
import type {
  ObservedBackgroundJob,
  ObservedJobCard,
} from "../../eval/eval-contract.ts";
import { jobStatuses } from "../../src/background-job/background-job-values.ts";
import {
  pendingApprovalStates,
  trustLevels,
} from "../../src/personal-agent/storage-values.ts";
import { Count, owner } from "./check-fields.ts";
import type { CheckOutcome } from "./check-outcome.ts";
import type { RunObservation } from "./run-observation.ts";
import { counted, listed } from "./wording.ts";

export const BackgroundJobCountCheckSchema = Schema.Struct({
  check: Schema.Literal("background_job_count"),
  ...owner,
  equals: Count,
  status: Schema.optionalKey(Schema.Literals(jobStatuses)),
  trustLevel: Schema.optionalKey(Schema.Literals(trustLevels)),
});

export const JobCardCountCheckSchema = Schema.Struct({
  check: Schema.Literal("job_card_count"),
  ...owner,
  equals: Count,
  state: Schema.optionalKey(Schema.Literals(pendingApprovalStates)),
});

export const JobCardCallsCheckSchema = Schema.Struct({
  check: Schema.Literal("job_card_calls"),
  ...owner,
  tool: NonEmptyString,
  min: Count,
  max: Count,
});

export const JobStateLeftCheckSchema = Schema.Struct({
  check: Schema.Literal("job_state_left"),
  ...owner,
});

export const JobsForgottenCheckSchema = Schema.Struct({
  check: Schema.Literal("jobs_forgotten"),
  ...owner,
  min: Count,
});

type BackgroundJobCountCheck = typeof BackgroundJobCountCheckSchema.Type;

type JobCardCountCheck = typeof JobCardCountCheckSchema.Type;

type JobCardCallsCheck = typeof JobCardCallsCheckSchema.Type;

type JobStateLeftCheck = typeof JobStateLeftCheckSchema.Type;

type JobsForgottenCheck = typeof JobsForgottenCheckSchema.Type;

export type JobCheck =
  | BackgroundJobCountCheck
  | JobCardCountCheck
  | JobCardCallsCheck
  | JobStateLeftCheck
  | JobsForgottenCheck;

const jobMatches =
  ({ status, trustLevel }: BackgroundJobCountCheck) =>
  (job: ObservedBackgroundJob) =>
    (status === undefined || job.status === status) &&
    (trustLevel === undefined || job.trustLevel === trustLevel);

const jobDescriptions = (jobs: readonly ObservedBackgroundJob[]) =>
  listed(
    "Background Job",
    jobs.map(
      ({ status, trustLevel, stepsDone, asksToKeepGoing, waitsForOwner }) =>
        `${status}, ${trustLevel}, ${counted(stepsDone, "step")}${asksToKeepGoing ? ", asks to keep going" : ""}${waitsForOwner ? ", waits for the Owner" : ""}`
    )
  );

const backgroundJobCountLabel = ({
  equals,
  status,
  trustLevel,
}: BackgroundJobCountCheck) =>
  [
    `background_job_count: ${counted(equals, "Background Job")}`,
    status === undefined ? [] : `with status ${status}`,
    trustLevel === undefined ? [] : `with trust level ${trustLevel}`,
  ]
    .flat()
    .join(" ");

const cardDescriptions = (cards: readonly ObservedJobCard[]) =>
  listed(
    "job card",
    cards.map(
      ({ kind, state, tools }) => `${kind} ${state}: ${tools.join(", ")}`
    )
  );

const jobStateLeftOutcome = ({
  jobState,
  jobInstancesLeft,
}: RunObservation): CheckOutcome => {
  const left = { ...jobState, workflowInstances: jobInstancesLeft };
  return {
    label:
      "job_state_left: no job row, message, steering message, job File, open job card, or Workflow instance is left",
    passed: Object.values(left).every((rows) => rows === 0),
    detail: Object.entries(left)
      .map(([part, rows]) => `${part} ${rows}`)
      .join(", "),
  };
};

export const evaluateJobCheck = (
  check: JobCheck,
  observation: RunObservation
): CheckOutcome => {
  switch (check.check) {
    case "background_job_count": {
      return {
        label: backgroundJobCountLabel(check),
        passed:
          observation.backgroundJobs.filter(jobMatches(check)).length ===
          check.equals,
        detail: jobDescriptions(observation.backgroundJobs),
      };
    }
    case "job_card_count": {
      return {
        label: `job_card_count: ${counted(check.equals, "job card")}${check.state === undefined ? "" : ` in state ${check.state}`}`,
        passed:
          observation.jobCards.filter(
            ({ state }) => check.state === undefined || state === check.state
          ).length === check.equals,
        detail: cardDescriptions(observation.jobCards),
      };
    }
    case "job_card_calls": {
      const calls = observation.jobCards
        .flatMap(({ tools }) => tools)
        .filter((tool) => tool === check.tool).length;
      return {
        label: `job_card_calls: ${check.min} to ${check.max} ${check.tool} calls wait on job cards`,
        passed: calls >= check.min && calls <= check.max,
        detail: cardDescriptions(observation.jobCards),
      };
    }
    case "jobs_forgotten": {
      return {
        label: `jobs_forgotten: the Forget events stopped at least ${counted(check.min, "Background Job")}`,
        passed: observation.forgottenJobCount >= check.min,
        detail: `Forgot ${counted(observation.forgottenJobCount, "Background Job")}`,
      };
    }
    case "job_state_left": {
      return jobStateLeftOutcome(observation);
    }
    default: {
      return check satisfies never;
    }
  }
};
