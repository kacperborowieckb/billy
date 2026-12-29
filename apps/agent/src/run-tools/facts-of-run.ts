import { Option } from "effect";

import type { ApprovalOrigin } from "../approval/approval-origin.ts";
import type { BackgroundJob } from "../background-job/background-job-row.ts";
import type { JobOrigin } from "../background-job/background-job-values.ts";
import type { TurnModelTask } from "../personal-agent/storage-values.ts";
import type { ScheduleActionTag } from "../schedule/schedule-action.ts";
import type { Schedule } from "../schedule/schedule.ts";
import { runFacts } from "./run-facts.ts";
import type { RunFacts } from "./run-facts.ts";

export const factsOfTurn = {
  reply: runFacts.ownerMessage,
  scheduled_task: runFacts.scheduledTask,
  proactive: runFacts.followUp,
  trigger: runFacts.trigger,
} as const satisfies Record<TurnModelTask, RunFacts>;

export const factsOfScheduleAction = {
  SendText: runFacts.reminder,
  RunPrompt: runFacts.scheduledTask,
  CheckIn: runFacts.checkIn,
  Coach: runFacts.coaching,
  NightReview: runFacts.nightReview,
  RunStoredScript: runFacts.storedScript,
  QuietLook: runFacts.quietLook,
  PlannedJob: runFacts.goalResearch,
  FirstLook: runFacts.firstLook,
} as const satisfies Record<ScheduleActionTag, RunFacts>;

export const factsOfSchedule = ({
  action,
  setBy,
}: Pick<Schedule, "action" | "setBy">): RunFacts =>
  action._tag === "RunPrompt" && setBy === "agent"
    ? runFacts.followUp
    : factsOfScheduleAction[action._tag];

export const factsOfJob = {
  owner_message: runFacts.job,
  schedule: runFacts.ownJob,
  trigger: runFacts.ownJob,
  goal_plan: runFacts.goalResearch,
} as const satisfies Record<JobOrigin, RunFacts>;

const factsOfJobWork = (
  { origin, startContext }: Pick<BackgroundJob, "origin" | "startContext">,
  isFormErrand: boolean
): RunFacts => {
  if (origin !== "goal_plan") {
    return factsOfJob[origin];
  }
  if (isFormErrand) {
    return runFacts.goalFormErrand;
  }
  return Option.exists(
    startContext,
    ({ goalWork }) => goalWork?.kind === "draft"
  )
    ? runFacts.goalDraft
    : runFacts.goalResearch;
};

export const factsOfRunningJob = (
  job: Pick<BackgroundJob, "origin" | "startContext">,
  {
    isFormErrand,
    leavesOutResults,
  }: { readonly isFormErrand: boolean; readonly leavesOutResults: boolean }
): RunFacts => ({ ...factsOfJobWork(job, isFormErrand), leavesOutResults });

export const factsOfPart = (origin: JobOrigin): RunFacts => ({
  ...runFacts.part,
  startedBy: factsOfJob[origin].startedBy,
  sendsPictures: factsOfJob[origin].sendsPictures,
});

export const factsOfApprovedCall = (origin: ApprovalOrigin): RunFacts =>
  origin._tag === "BackgroundJobRun"
    ? {
        ...runFacts.approvedCall,
        owner: [...runFacts.approvedCall.owner, "tapped a card of a job"],
      }
    : runFacts.approvedCall;
