export const labEdgeRoutes = [
  {
    method: "GET",
    path: "/operator/lab/runs",
    access:
      "Operator token as Authorization: Bearer, only for an Owner who did not join with an Invite",
    purpose:
      "Lists the newest runs of one Owner for Billy Lab, newest first (query ownerId, and until as an ISO 8601 time; at most 50): each Trace, and each wake with no Trace, with its kind, outcome, reason, tools, and cost. The reason can hold text of the run. For an Owner who joined with an Invite it answers 403 with no content.",
  },
  {
    method: "GET",
    path: "/operator/lab/run",
    access:
      "Operator token as Authorization: Bearer, only for an Owner who did not join with an Invite",
    purpose:
      "Opens one run of one Owner for Billy Lab (query ownerId and run) with its content: the first model request with a mark on each part that is not exact, each step with its tool calls, inputs, results, and gate decisions, tokens, cost, the Journal Entries, and what the Owner got. It masks secrets and Contact Details and only reads. For an Owner who joined with an Invite it answers 403 with no content.",
  },
] as const;
