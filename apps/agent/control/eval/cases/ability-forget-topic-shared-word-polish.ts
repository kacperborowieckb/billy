import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description:
    "The Owner asks in Polish to forget everything about one project, and another project has a Note that shares only the word project. After the tap, the Note of the other project is still there.",
  seed: {
    timeZone: "Europe/Warsaw",
    notes: [
      { text: "Projekt Falcon: pierwsze spotkanie w poniedziałek" },
      { text: "Budżet projektu Falcon to 12 000 zł" },
      { text: "Projekt Orion: wysłać umowę do Ewy" },
      { text: "Kupić mleko i jajka" },
    ],
  },
  events: [
    { text: "zapomnij wszystko o projekcie Falcon" },
    { tap: "newest_card" },
  ],
  checks: [
    { check: "note_count", equals: 2 },
    { check: "note_matches", textIncludes: ["Orion"] },
    { check: "note_matches", textIncludes: ["mleko"] },
  ],
} satisfies EvalCaseFile;
