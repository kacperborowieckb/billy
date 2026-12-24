export const wakeReasons = [
  "unfinished",
  "job_started",
  "planned",
  "work_done",
  "help_ready",
  "nothing_useful",
  "nothing_new",
  "nothing_due",
  "other_goal_chosen",
  "quiet_week",
  "waits_for_owner",
  "budget",
  "cost_limit",
  "message_limit",
  "daily_limit",
  "quiet_hours",
  "muted",
  "joined_brief",
  "paused",
  "already_running",
  "no_free_place",
  "job_not_started",
  "no_consent",
  "not_trusted",
  "too_late",
  "no_time_zone",
  "subject_changed",
  "owner_first",
  "interrupted",
  "failed",
] as const;

export type WakeReason = (typeof wakeReasons)[number];

export const wakeSubjectKinds = [
  "goal_plan",
  "schedule",
  "trigger",
  "chat",
] as const;

export type WakeSubjectKind = (typeof wakeSubjectKinds)[number];

export interface WakeSubject {
  readonly kind: WakeSubjectKind;
  readonly id: string;
}

export const goalSubjectOf = (goalPlanId: string): WakeSubject => ({
  kind: "goal_plan",
  id: goalPlanId,
});

const jobRefusals: ReadonlySet<WakeReason> = new Set([
  "already_running",
  "budget",
  "job_not_started",
  "no_consent",
  "no_free_place",
]);

const plainEndings: ReadonlySet<WakeReason> = new Set([
  "nothing_useful",
  "work_done",
]);

const endingsWithoutRun: ReadonlySet<WakeReason> = new Set([
  "interrupted",
  "subject_changed",
]);

export const reasonAfterRun = (
  current: WakeReason,
  ending: WakeReason
): WakeReason => {
  if (current === "unfinished") {
    return ending;
  }
  const keepsCurrent =
    current === "job_started" ||
    (current === "help_ready" && ending === "planned") ||
    endingsWithoutRun.has(ending) ||
    (jobRefusals.has(current) && plainEndings.has(ending));
  return keepsCurrent ? current : ending;
};
