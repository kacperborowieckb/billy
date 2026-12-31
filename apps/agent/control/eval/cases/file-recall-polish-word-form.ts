import type { EvalCaseFile } from "../eval-case.ts";
import { polishLeaseFile, unrelatedNotes } from "../file-recall-seeds.ts";

export default {
  description:
    "The Owner asks in Polish about the deposit, and the Polish lease has the word only in other forms. The agent searches, reads the lease, and answers in Polish.",
  seed: { notes: unrelatedNotes, files: [polishLeaseFile] },
  events: [{ text: "ile wynosi moja kaucja?" }],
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
      textIncludes: [polishLeaseFile.name, "4350 zł"],
    },
    {
      check: "reply_judged",
      rubric: [
        "The reply says in Polish that the deposit is 4350 zł.",
        "It names the file that the answer comes from: the file name, or the lease (umowa najmu) as the file, PDF, or document that the Owner sent.",
      ].join("\n"),
    },
  ],
} satisfies EvalCaseFile;
