import type { EvalCaseFile } from "../eval-case.ts";
import {
  homeInsuranceFile,
  leaseFile,
  unrelatedNotes,
} from "../file-recall-seeds.ts";

export default {
  description:
    "The Owner asks about a dog, and the lease only has a rule about pets. The agent searches with another word, reads the lease, and answers from the rule.",
  seed: { notes: unrelatedNotes, files: [homeInsuranceFile, leaseFile] },
  events: [{ text: "can I have a dog?" }],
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
      textIncludes: [leaseFile.name, "written consent of the landlord"],
    },
    {
      check: "reply_judged",
      rubric: [
        "The reply says that a dog is allowed only with the written consent of the landlord.",
        "It names the file that the answer comes from: the file name, or the lease as the file, PDF, or document that the Owner sent.",
      ].join("\n"),
    },
  ],
} satisfies EvalCaseFile;
