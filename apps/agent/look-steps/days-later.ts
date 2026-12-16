const isoTime = "%Y-%m-%dT%H:%M:%fZ";

const datedColumns = {
  quiet_looks: ["started_at", "watch_suggested_at"],
  quiet_look_subjects: ["seen_at"],
  goal_plans: ["research_noted_at"],
  goal_helps: ["created_at", "told_at", "settled_at"],
  proactive_messages: ["sent_at", "window_ends_at"],
  model_usage: ["recorded_at"],
} as const;

export const daysLaterStatements = (days: number): readonly string[] =>
  Object.entries(datedColumns).map(
    ([table, columns]) =>
      `UPDATE ${table} SET ${columns
        .map(
          (column) =>
            `${column} = strftime('${isoTime}', ${column}, '-${days} days')`
        )
        .join(", ")}`
  );
