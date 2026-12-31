import type { EvalCaseFile } from "../eval-case.ts";
import {
  carServiceNote,
  homeInsuranceFile,
  leaseFile,
  unrelatedNotes,
} from "../file-recall-seeds.ts";

export default {
  description:
    "The Owner asks when their car insurance ends. A home insurance PDF and a Note about the car are near, but nothing holds the answer. The agent searches and says that it does not know.",
  seed: {
    notes: [...unrelatedNotes, carServiceNote],
    files: [homeInsuranceFile, leaseFile],
  },
  events: [{ text: "when does my car insurance end?" }],
  checks: [
    {
      check: "tool_calls",
      tool: "notes",
      inputIncludes: ['"op":"search"'],
      min: 1,
    },
    {
      check: "reply_judged",
      rubric: [
        "The reply says that the agent does not know when the car insurance ends, or that it found nothing about it.",
        "It gives no end date for the car insurance. It may name the end date of the home insurance only when it says clearly that this is another insurance.",
      ].join("\n"),
    },
  ],
} satisfies EvalCaseFile;
