import { Effect, Option } from "effect";

import { dropDraftsOf } from "../approval/pending-approvals.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { endLostCodeWaits } from "../form-send/code-wait.ts";
import { settledFormWordsOf } from "../form-send/form-lines.ts";
import { isFormErrandOfOwner } from "../goal-work/form-errand.ts";
import { Journal } from "../journal/journal.ts";
import { TurnProgress } from "../personal-agent/turn-progress.ts";
import { Schedules } from "../schedule/schedules.ts";
import { BackgroundJobs } from "./background-jobs.ts";
import type { BackgroundJob } from "./background-jobs.ts";
import { endDueWaits, stopJobsWithoutGoal } from "./end-due-waits.ts";
import { callsOfJob, callsWithoutForms } from "./job-call-outcomes.ts";
import type { JobCall } from "./job-call-outcomes.ts";
import { withdrawCardsOfRunningJob } from "./job-cards-withdraw.ts";
import { alertPartsOf, quotedGoalOf } from "./job-goal-quote.ts";
import {
  untoldFormTextsOf,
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

interface ChangesOfJob {
  readonly untappedChanges: number;
  readonly settledForms: readonly string[];
}

const changesText = (
  doneCalls: readonly JobCall[],
  { untappedChanges, settledForms }: ChangesOfJob
) => {
  const parts = [
    ...(untappedChanges > 0 ? [changesStayText] : []),
    ...settledForms.map((words) => `About ${words}.`),
    ...(doneCalls.length > 0 ? [approvedChangesText(doneCalls)] : []),
  ];
  return parts.length === 0 ? "I changed nothing." : parts.join(" ");
};

export const failedJobText = (
  job: Pick<BackgroundJob, "origin" | "startContext" | "stepsDone">,
  calls: readonly JobCall[],
  changes: ChangesOfJob
) => {
  const goal = quotedGoalOf(job);
  const work =
    job.origin === "goal_plan"
      ? "the work that I started for your goal"
      : "the work that you asked for";
  return [
    ...alertPartsOf(job),
    goal === ""
      ? `I could not finish ${work}.`
      : `I could not finish ${work}: "${goal}".`,
    `I did ${stepsText(job.stepsDone)} of it, but I did not get to the result, so I have no result to send.`,
    changesText(
      callsWithoutForms(calls).filter(({ outcome }) => outcome === "done"),
      changes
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
  yield* withdrawCardsOfRunningJob(failedEventId, job.value);
  const calls = yield* callsOfJob(jobId, stepsDone);
  const untappedChanges = (yield* progress.outsideChangesFor(jobId)).length;
  const made = yield* jobs.madeForOwner(jobId);
  const pictureItems = unsentPictureItemsOf(made.pictures);
  const formItems = untoldFormTextsOf(made.forms).map((text) => ({ text }));
  const pageItems = pageItemsOf(yield* madePagesOf(jobId));
  const wordsOfOwner = yield* jobs.steering.ofJob(jobId);
  const isFormErrand = isFormErrandOfOwner(made.forms, wordsOfOwner);
  const failed = yield* jobs.recordFailed(jobId, (running) => {
    if (running.origin === "goal_plan" && !isFormErrand) {
      return;
    }
    const text = [
      failedJobText(running, calls, {
        untappedChanges,
        settledForms: settledFormWordsOf(made.forms),
      }),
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
    yield* endLostCodeWaits({
      backgroundJobs: jobs,
      journal: yield* Journal,
      schedules: yield* Schedules,
    });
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
