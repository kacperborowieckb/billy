const isoTime = "%Y-%m-%dT%H:%M:%fZ";

const datedColumns = {
  inbox_events: ["received_at", "sent_at"],
  quiet_looks: ["started_at", "watch_suggested_at"],
  quiet_look_subjects: ["seen_at"],
  goal_plans: ["changed_at"],
  work_log_entries: ["recorded_at"],
  planned_jobs: ["planned_at", "changed_at"],
  background_jobs: ["started_at", "budget_wait_until"],
  goal_helps: ["created_at", "told_at", "settled_at", "labelled_at"],
  proactive_messages: ["sent_at", "window_ends_at"],
  model_usage: ["recorded_at"],
} as const;

const earlier = (time: string, days: number) =>
  `strftime('${isoTime}', ${time}, '-${days} days')`;

const ruleTimesEarlier = (days: number) =>
  `UPDATE goal_plans SET help_rules = (SELECT json_group_array(json_set(rule.value, '$.at', ${earlier("json_extract(rule.value, '$.at')", days)})) FROM json_each(goal_plans.help_rules) AS rule)`;

const labelCursorsEarlier = (days: number) =>
  `UPDATE night_review_steps SET cursor = json_set(cursor, '$.windowEndsAt', ${earlier("json_extract(cursor, '$.windowEndsAt')", days)}) WHERE json_extract(cursor, '$.windowEndsAt') <> ''`;

export const daysLaterStatements = (days: number): readonly string[] => [
  ...Object.entries(datedColumns).map(
    ([table, columns]) =>
      `UPDATE ${table} SET ${columns
        .map((column) => `${column} = ${earlier(column, days)}`)
        .join(", ")}`
  ),
  ruleTimesEarlier(days),
  labelCursorsEarlier(days),
];
