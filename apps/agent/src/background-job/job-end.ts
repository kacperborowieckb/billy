import { Effect, Option } from "effect";

import { dropDraftsOf } from "../approval/pending-approvals.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { TurnProgress } from "../personal-agent/turn-progress.ts";
import { Schedules } from "../schedule/schedules.ts";
import { BackgroundJobs } from "./background-jobs.ts";
import type { BackgroundJob } from "./background-jobs.ts";
import { callsOfJob } from "./job-call-outcomes.ts";
import type { JobCall } from "./job-call-outcomes.ts";
import { sendDueJobMessages } from "./job-messages.ts";
import { jobTurnEventIdOf } from "./job-turn-event-id.ts";

const quotedGoalCharacters = 200;

const quotedGoalOf = ({ startContext }: Pick<BackgroundJob, "startContext">) =>
  Option.match(startContext, {
    onNone: () => "",
    onSome: ({ goal }) =>
      goal.length > quotedGoalCharacters
        ? `${goal.slice(0, quotedGoalCharacters)}…`
        : goal,
  });

const stepsText = (steps: number) =>
  steps === 1 ? "1 step" : `${steps} steps`;

export const changesWithReceiptsText =
  "The changes that I made with no tap are in my messages with Undo buttons.";

const approvedChangesText = (doneCalls: readonly JobCall[]) =>
  [
    "I made these changes that you approved:",
    ...doneCalls.map(({ summary }) => `- ${summary}`),
  ].join("\n");

const changesText = (
  doneCalls: readonly JobCall[],
  untappedChanges: number
) => {
  const parts = [
    ...(untappedChanges > 0 ? [changesWithReceiptsText] : []),
    ...(doneCalls.length > 0 ? [approvedChangesText(doneCalls)] : []),
  ];
  return parts.length === 0 ? "I changed nothing." : parts.join(" ");
};

export const failedJobText = (
  job: Pick<BackgroundJob, "startContext" | "stepsDone">,
  calls: readonly JobCall[],
  untappedChanges: number
) => {
  const goal = quotedGoalOf(job);
  return [
    goal === ""
      ? "I could not finish the work that you asked for."
      : `I could not finish the work that you asked for: "${goal}".`,
    `I did ${stepsText(job.stepsDone)} of it, but I did not get to the result, so I have no result to send.`,
    changesText(
      calls.filter(({ outcome }) => outcome === "done"),
      untappedChanges
    ),
  ].join(" ");
};

export const failBackgroundJob = Effect.fnUntraced(function* failBackgroundJob(
  jobId: string
) {
  const jobs = yield* BackgroundJobs;
  const job = yield* jobs.byId(jobId);
  if (Option.isNone(job)) {
    return false;
  }
  const { stepsDone } = job.value;
  yield* dropDraftsOf(jobTurnEventIdOf(jobId, stepsDone + 1));
  const calls = yield* callsOfJob(jobId, stepsDone);
  const untappedChanges = (yield* (yield* TurnProgress).outsideChangesFor(
    jobId
  )).length;
  return yield* jobs.recordFailed(jobId, (failed) => ({
    kind: "failure",
    text: failedJobText(failed, calls, untappedChanges),
  }));
});

export const tendBackgroundJobs = Effect.fnUntraced(
  function* tendBackgroundJobs(behavior: BehaviorConfig) {
    const jobs = yield* BackgroundJobs;
    yield* sendDueJobMessages(behavior);
    yield* jobs.deleteEndedInstances(
      behavior.endedJobInstanceDeleteDelayMillis
    );
    yield* (yield* Schedules).rearmWithoutFailing;
  },
  Effect.catchCause((cause) =>
    Effect.logError("The Background Jobs were not tended", cause)
  )
);
