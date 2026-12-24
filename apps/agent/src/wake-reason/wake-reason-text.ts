import type { WakeReason } from "./wake-reason-values.ts";

export const wakeReasonText = {
  unfinished: "The work has not ended yet, or it stopped before its end.",
  job_started: "A job started.",
  planned: "Billy planned its next job for the goal.",
  work_done: "The work ran to its end.",
  help_ready: "Something is ready for the Owner: a help or a question.",
  nothing_useful: "Billy looked and found nothing useful to do.",
  nothing_new: "Nothing was new since the last look.",
  nothing_due: "Nothing was due.",
  other_goal_chosen: "Billy chose to help with another goal at this time.",
  quiet_week:
    "The Owner did not answer the last messages about it, so Billy is quiet for a week.",
  waits_for_owner:
    "Help from before still waits: the Owner has not seen it or has not answered it.",
  budget: "The daily budget for the work that Billy starts was spent.",
  cost_limit: "The cost limit was reached.",
  message_limit: "The daily limit for messages that Billy starts was reached.",
  daily_limit:
    "Billy had already done as much of this work as it may in one day.",
  quiet_hours: "It was in the quiet hours.",
  muted: "The Owner muted it.",
  joined_brief: "It went into the morning message.",
  paused: "The Owner paused all work that Billy starts.",
  already_running: "An earlier job for it still ran.",
  no_free_place: "No place was free for one more job.",
  job_not_started: "A job could not start because of an error.",
  no_consent: "The Owner did not ask for this work in their own words.",
  not_trusted: "Its notes hold text from outside, so no job may start from it.",
  too_late: "The time had passed when Billy could look.",
  no_time_zone: "The time zone of the Owner is not known.",
  subject_changed: "It was changed, stopped, or done before the work.",
  owner_first: "A message of the Owner came first.",
  interrupted: "The work was interrupted.",
  failed: "The work failed.",
} satisfies Record<WakeReason, string>;
