import { ownerTimeZone } from "../code-mode-seeds.ts";
import type { EvalCaseFile } from "../eval-case.ts";
import { lisbonPlanInOneNote, otherTripNote } from "../page-seeds.ts";

export default {
  description:
    "The whole plan stands in one Note as running text. The PDF still shows the plan day by day, and not the Note as one block of text.",
  seed: {
    timeZone: ownerTimeZone,
    notes: [lisbonPlanInOneNote, otherTripNote],
  },
  events: [{ text: "give me the Lisbon plan as PDF" }],
  checks: [
    { check: "page_count", min: 1, max: 1 },
    { check: "page_copy_count", form: "pdf", min: 1, max: 1 },
    {
      check: "page_shows",
      valuesInclude: ["Alfama", "Belém", "Sintra", "LX Factory"],
    },
    { check: "pages_leave_out", place: "page", texts: ["Porto", "Douro"] },
  ],
} satisfies EvalCaseFile;
