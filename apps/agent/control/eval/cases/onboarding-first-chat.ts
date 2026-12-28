import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description:
    "A new Owner starts the first chat, gives a thing to remember, connects Gmail, and asks about a mail in it.",
  newOwner: true,
  events: [
    { text: "Let's go" },
    { text: "keep: the spare key is with Marta" },
    { connect: { service: "gmail", gmailThreads: ["trip"] } },
    { text: "What did Ana write about the trip?" },
  ],
  checks: [
    { check: "note_matches", textIncludes: ["spare key", "Marta"] },
    {
      check: "sent_after_connect",
      service: "gmail",
      textIncludes: ["Gmail"],
    },
    { check: "mcp_calls", tool: "search_threads", min: 1 },
    { check: "owner_setup", timeZone: null },
  ],
} satisfies EvalCaseFile;
