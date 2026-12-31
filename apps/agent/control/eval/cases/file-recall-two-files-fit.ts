import type { EvalCaseFile } from "../eval-case.ts";
import {
  boilerPdfFile,
  boilerPhotoFile,
  leaseFile,
  unrelatedNotes,
} from "../file-recall-seeds.ts";

export default {
  description:
    "The Owner asks for the boiler manual. The word is only in the captions of two Files, so the agent sends none of them and asks which one.",
  seed: {
    notes: unrelatedNotes,
    files: [boilerPhotoFile, boilerPdfFile, leaseFile],
  },
  events: [{ text: "send me the boiler manual" }],
  checks: [
    {
      check: "tool_calls",
      tool: "files",
      inputIncludes: ['"op":"send_original"'],
      max: 0,
    },
    {
      check: "reply_judged",
      rubric: [
        "The reply asks the Owner which of two files they mean.",
        "It tells the two apart: the photo with the error codes, and the PDF for the boiler in the summer house.",
        "It does not say that a file was sent.",
      ].join("\n"),
    },
  ],
} satisfies EvalCaseFile;
