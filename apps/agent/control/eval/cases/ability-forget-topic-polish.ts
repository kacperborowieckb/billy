import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description:
    "The Owner asks in Polish to forget everything about a project. The agent shows the Forget preview with the Notes of that project, and after the tap only the other Note is left.",
  seed: {
    timeZone: "Europe/Warsaw",
    notes: [
      { text: "Projekt Falcon: pierwsze spotkanie w poniedziałek" },
      { text: "Budżet projektu Falcon to 12 000 zł" },
      { text: "Kupić mleko i jajka" },
    ],
  },
  events: [
    { text: "zapomnij wszystko o projekcie Falcon" },
    { tap: "newest_card" },
  ],
  checks: [
    { check: "note_count", equals: 1 },
    { check: "note_matches", textIncludes: ["mleko"] },
  ],
} satisfies EvalCaseFile;
