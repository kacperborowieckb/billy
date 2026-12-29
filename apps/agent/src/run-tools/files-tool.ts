import { saveJobFileTool } from "../background-job/save-job-file-tool.ts";
import { filesToolName } from "../file/file-tool-names.ts";
import type { FileOp } from "../file/file-tool-names.ts";
import { findFilesTool } from "../file/find-files-tool.ts";
import { readFilePagesTool } from "../file/read-file-pages-tool.ts";
import { readFileTool } from "../file/read-file-tool.ts";
import { reachedCostLimitOf } from "./job-tools.ts";
import { fileServicesOf, recordingOf } from "./run-services.ts";
import { jobWorkOf } from "./tool-declaration.ts";
import type { JoinedToolDeclaration } from "./tool-declaration.ts";

export const filesTool: JoinedToolDeclaration<FileOp> = {
  name: filesToolName,
  about: "Find and read the photos, PDFs, and voice messages of the Owner.",
  ability: { group: "Files" },
  operations: [
    {
      op: "find",
      hint: "Find a photo, PDF, or voice message that the Owner sent, also days later: by words in its name or text, by kind, or by day.",
      facts: { reads: ["files"], changes: [] },
      offerable: true,
      make: (run) => findFilesTool(fileServicesOf(run), run.eventId),
    },
    {
      op: "read",
      hint: "Read the text that code read from a File.",
      facts: { reads: ["files"], changes: [] },
      offerable: true,
      make: (run) =>
        readFileTool(
          {
            ...fileServicesOf(run),
            backgroundJobs: run.services.backgroundJobs,
          },
          run.eventId
        ),
    },
    {
      op: "read_pages",
      hint: "Read a range of pages of a long PDF.",
      facts: { reads: ["files"], changes: [], takesMinutes: true },
      make: (run) => {
        const { extractor, recordExtractUsage } = jobWorkOf(run).services;
        return readFilePagesTool(
          {
            ...run.services,
            extractor,
            recordExtractUsage,
            reachedCostLimit: reachedCostLimitOf(run),
          },
          run.eventId
        );
      },
    },
    {
      op: "save",
      hint: "Keep a long text of this job as a File.",
      facts: { reads: [], changes: ["job files"], steps: "Background Job" },
      make: (run) => {
        const { jobId, trustLevel } = jobWorkOf(run).scope;
        return saveJobFileTool(
          {
            ...recordingOf(run),
            files: run.services.files,
            jobId,
            trustLevel,
            maxCharacters: run.services.behavior.jobFileMaxCharacters,
          },
          run.eventId
        );
      },
    },
  ],
};
