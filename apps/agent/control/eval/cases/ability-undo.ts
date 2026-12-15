import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description:
    "The Owner says that a task is done and then takes it back with two words. The agent closes the Open Loop, and the undo with a tap opens it again.",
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
    { check: "tool_calls", tool: "close_open_loop", min: 1 },
    { check: "tool_calls", tool: "undo_receipt_item", min: 1 },
    { check: "open_loop", noteIncludes: ["dentist"], state: "open" },
  ],
} satisfies EvalCaseFile;
