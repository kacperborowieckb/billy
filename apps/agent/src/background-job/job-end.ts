import { Effect, Option } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { Schedules } from "../schedule/schedules.ts";
import { BackgroundJobs } from "./background-jobs.ts";
import type { BackgroundJob } from "./background-jobs.ts";
import { sendDueJobMessages } from "./job-messages.ts";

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

export const failedJobText = (
  job: Pick<BackgroundJob, "startContext" | "stepsDone">
) => {
  const goal = quotedGoalOf(job);
  return [
    goal === ""
      ? "I could not finish the work that you asked for."
      : `I could not finish the work that you asked for: "${goal}".`,
    `I did ${stepsText(job.stepsDone)} of it, but I did not get to the result, so I have no result to send. I changed nothing.`,
  ].join(" ");
};

export const failBackgroundJob = Effect.fnUntraced(function* failBackgroundJob(
  jobId: string
) {
  const jobs = yield* BackgroundJobs;
  return yield* jobs.recordFailed(jobId, (job) => ({
    kind: "failure",
    text: failedJobText(job),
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
