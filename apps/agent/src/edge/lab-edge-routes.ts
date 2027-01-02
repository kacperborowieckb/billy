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
    access: "Operator token as Authorization: Bearer",
    purpose:
      "Opens one run of one Owner for Billy Lab (query ownerId and run) with its content: the first model request with a mark on each part that is not exact, each step with its tool calls, inputs, results, and gate decisions, tokens, cost, the Journal Entries, and what the Owner got. It masks secrets and Contact Details and only reads. For an Owner who joined with an Invite it opens only a run that is attached to their feedback, and else answers 403 with no content.",
  },
  {
    method: "GET",
    path: "/operator/lab/feedback",
    access: "Operator token as Authorization: Bearer",
    purpose:
      "Lists the feedback that one Owner sent with /feedback, newest first (query ownerId): the words of the Owner, and each attached run with its kind, outcome, reason, tools, and cost. The first run is the one that the feedback is about. It also works for an Owner who joined with an Invite.",
  },
  {
    method: "POST",
    path: "/operator/lab/feedback/close",
    access: "Operator token as Authorization: Bearer",
    purpose:
      "Deletes one feedback of one Owner (query ownerId and feedback). Its runs then follow the Trace retention again, and the Operator cannot open them any more when the Owner joined with an Invite.",
  },
] as const;
