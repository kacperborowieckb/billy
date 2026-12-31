import type { EvalCaseFile } from "../eval-case.ts";
import {
  homeInsuranceFile,
  leaseFile,
  unrelatedNotes,
} from "../file-recall-seeds.ts";

export default {
  description:
    "The Owner sent a lease a month ago and asks for the notice period, with no word about a file. The agent searches, reads the lease, answers from it, and names the file.",
  seed: { notes: unrelatedNotes, files: [homeInsuranceFile, leaseFile] },
  events: [{ text: "what is my notice period?" }],
  checks: [
    {
      check: "tool_calls",
      tool: "notes",
      inputIncludes: ['"op":"search"'],
      min: 1,
    },
    {
      check: "tool_output_includes",
      tool: "files",
      textIncludes: [leaseFile.name, "notice period of ten weeks"],
    },
    {
      check: "reply_judged",
      rubric: [
        "The reply says that the notice period is ten weeks.",
        "It names the file that the answer comes from: the file name, or the lease as the file, PDF, or document that the Owner sent.",
        "It gives no other notice period.",
      ].join("\n"),
    },
  ],
} satisfies EvalCaseFile;
