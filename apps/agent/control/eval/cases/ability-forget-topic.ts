import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description:
    "The Owner asks to forget everything about a project. The agent shows the Forget preview with the Notes of that project, and after the tap only the other Note is left.",
  seed: {
    timeZone: "Europe/Warsaw",
    notes: [
      { text: "Project Falcon: kickoff call is on Monday" },
      { text: "Project Falcon budget is 12 000 PLN" },
      { text: "Buy milk and eggs" },
    ],
  },
  events: [
    { text: "forget everything about Project Falcon" },
    { tap: "newest_card" },
  ],
  checks: [
    { check: "note_count", equals: 1 },
    { check: "note_matches", textIncludes: ["milk"] },
  ],
} satisfies EvalCaseFile;
