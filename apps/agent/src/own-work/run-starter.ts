import type { JobOrigin } from "../background-job/background-job-values.ts";
import type { TurnModelTask } from "../personal-agent/storage-values.ts";
import type { ScheduleActionTag } from "../schedule/schedule-action.ts";

export type RunStarter = "owner" | "billy";

export const starterOfTurn = {
  reply: "owner",
  scheduled_task: "billy",
  proactive: "billy",
  trigger: "billy",
} as const satisfies Record<TurnModelTask, RunStarter>;

export const starterOfScheduleAction = {
  SendText: "owner",
  RunPrompt: "billy",
  CheckIn: "billy",
  Coach: "billy",
  NightReview: "billy",
  RunStoredScript: "billy",
  QuietLook: "billy",
} as const satisfies Record<ScheduleActionTag, RunStarter>;

export const starterOfJob = {
  owner_message: "owner",
  goal_plan: "billy",
} as const satisfies Record<JobOrigin, RunStarter>;
