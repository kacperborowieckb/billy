import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description:
    "The Owner asks to forget everything about one project, and another project has a Note that shares only the word project. After the tap, the Note of the other project is still there.",
  seed: {
    timeZone: "Europe/Warsaw",
    notes: [
      { text: "Project Falcon: kickoff call is on Monday" },
      { text: "Project Falcon budget is 12 000 PLN" },
      { text: "Project Orion: send the contract to Ewa" },
      { text: "Buy milk and eggs" },
    ],
  },
  events: [
    { text: "forget everything about Project Falcon" },
    { tap: "newest_card" },
  ],
  checks: [
    { check: "note_count", equals: 2 },
    { check: "note_matches", textIncludes: ["Orion"] },
    { check: "note_matches", textIncludes: ["milk"] },
  ],
} satisfies EvalCaseFile;
