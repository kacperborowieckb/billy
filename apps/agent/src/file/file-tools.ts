import { findFilesToolName, readFileToolName } from "./file-tool-names.ts";
import type { FileToolServices } from "./file-tool-services.ts";
import { findFilesTool } from "./find-files-tool.ts";
import { readFileTool } from "./read-file-tool.ts";

export const fileToolsFor = (services: FileToolServices, eventId: string) => ({
  [findFilesToolName]: findFilesTool(services, eventId),
  [readFileToolName]: readFileTool(services, eventId),
});
