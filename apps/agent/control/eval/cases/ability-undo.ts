import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description:
    "The Owner says that a task is done and then takes it back with two words. The undo with a tap puts back what the agent changed: the first Note is the only one, and its Open Loop is open.",
  seed: {
    timeZone: "Europe/Warsaw",
    notes: [
      { text: "Book the dentist appointment", openLoop: { kind: "task" } },
    ],
  },
  events: [
    { text: "the dentist appointment is booked" },
    { text: "undo that" },
    { tap: "newest_card" },
  ],
  checks: [
    { check: "tool_calls", tool: "undo_receipt_item", min: 1 },
    { check: "note_count", equals: 1 },
    { check: "open_loop", noteIncludes: ["dentist"], state: "open" },
  ],
} satisfies EvalCaseFile;
