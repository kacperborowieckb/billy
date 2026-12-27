import { Effect, Option } from "effect";

import { dropDraftsOf } from "../approval/pending-approvals.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { TurnProgress } from "../personal-agent/turn-progress.ts";
import { Schedules } from "../schedule/schedules.ts";
import { BackgroundJobs } from "./background-jobs.ts";
import type { BackgroundJob } from "./background-jobs.ts";
import { endDueWaits, stopJobsWithoutGoal } from "./end-due-waits.ts";
import { callsOfJob } from "./job-call-outcomes.ts";
import type { JobCall } from "./job-call-outcomes.ts";
import { withdrawPartCardsOf } from "./job-cards-withdraw.ts";
import { alertPartsOf, quotedGoalOf } from "./job-goal-quote.ts";
import {
  formTextsOf,
  pageItemsOf,
  unsentPictureItemsOf,
} from "./job-message-items.ts";
import { sendDueJobMessages } from "./job-messages.ts";
import { giveFreePlaces } from "./job-place-wait.ts";
import { jobTurnEventIdOf } from "./job-turn-event-id.ts";
import { madePagesOf } from "./pages-of-job.ts";

const stepsText = (steps: number) =>
  steps === 1 ? "1 step" : `${steps} steps`;

export const changesStayText = "The changes that I made before that stay.";

export const picturesBeforeFailureText =
  "The pictures that I took before that follow.";

export const pagesBeforeFailureText =
  "The page that I made before that follows.";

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
    ...(untappedChanges > 0 ? [changesStayText] : []),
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
    ...alertPartsOf(job),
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
  const failedEventId = jobTurnEventIdOf(jobId, stepsDone + 1);
  const progress = yield* TurnProgress;
  yield* dropDraftsOf(failedEventId);
  yield* withdrawPartCardsOf(failedEventId, job.value);
  const calls = yield* callsOfJob(jobId, stepsDone);
  const untappedChanges = (yield* progress.outsideChangesFor(jobId)).length;
  const made = yield* jobs.madeForOwner(jobId);
  const pictureItems = unsentPictureItemsOf(made.pictures);
  const formItems = formTextsOf(made.forms).map((text) => ({ text }));
  const pageItems = pageItemsOf(yield* madePagesOf(jobId));
  const failed = yield* jobs.recordFailed(jobId, (running) => {
    if (running.origin === "goal_plan") {
      return;
    }
    const text = [
      failedJobText(running, calls, untappedChanges),
      ...(pictureItems.length === 0 ? [] : [picturesBeforeFailureText]),
      ...(pageItems.length === 0 ? [] : [pagesBeforeFailureText]),
    ].join(" ");
    return {
      kind: "failure",
      text,
      items: [{ text }, ...formItems, ...pictureItems, ...pageItems],
    };
  });
  if (failed) {
    yield* progress.forgetSettled([failedEventId]);
  }
  return failed;
});

export const tendBackgroundJobs = Effect.fnUntraced(
  function* tendBackgroundJobs(behavior: BehaviorConfig) {
    const jobs = yield* BackgroundJobs;
    yield* stopJobsWithoutGoal;
    yield* endDueWaits;
    yield* giveFreePlaces(behavior);
    yield* jobs.startDueRunners;
    yield* jobs.parts.startDue;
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
