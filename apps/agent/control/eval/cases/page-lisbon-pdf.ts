import { ownerTimeZone } from "../code-mode-seeds.ts";
import type { EvalCaseFile } from "../eval-case.ts";
import { lisbonNotes, otherTripNote } from "../page-seeds.ts";

export default {
  description:
    "The Owner wants a plan from the Notes as a PDF. Billy makes the page and sends one PDF of it, with nothing of another trip.",
  seed: { timeZone: ownerTimeZone, notes: [...lisbonNotes, otherTripNote] },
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
