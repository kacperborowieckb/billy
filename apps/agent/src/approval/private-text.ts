import { Schema } from "effect";

import { runBrowserTaskToolName } from "../browser-task/browser-task-names.ts";
import { runScriptToolName } from "../code-mode/script-api.ts";
import { readFileToolName } from "../file/file-tool-names.ts";
import { readFilePagesToolName } from "../file/read-file-pages-tool-name.ts";
import { holdsUntrustedContent } from "../notes/note.ts";
import { readPageToolName } from "../page-read/page-read-names.ts";
import { searchWebToolName } from "../web-search/web-search-names.ts";
import { isWorkLogWithoutPrivateText } from "../work-log/work-log-output.ts";
import {
  readWorkLogToolName,
  workLogToolName,
} from "../work-log/work-log-values.ts";
import type { ToolResultOfTurn } from "./source-connections.ts";

const publicWebToolNames: ReadonlySet<string> = new Set([
  runBrowserTaskToolName,
  readPageToolName,
  searchWebToolName,
]);

const isFileMadeByJob = Schema.is(
  Schema.Struct({ madeByJob: Schema.Literal(true) })
);

const isScriptOverStoredOutsideText = Schema.is(
  Schema.Struct({ readStoredOutsideText: Schema.Literal(true) })
);

const holdsNoPrivateText = ({ toolName, output }: ToolResultOfTurn) => {
  if (toolName === readFileToolName || toolName === readFilePagesToolName) {
    return !isFileMadeByJob(output);
  }
  if (toolName === runScriptToolName) {
    return !isScriptOverStoredOutsideText(output);
  }
  if (toolName === workLogToolName || toolName === readWorkLogToolName) {
    return isWorkLogWithoutPrivateText(output);
  }
  return publicWebToolNames.has(toolName);
};

export const mayHoldPrivateTextOf = (result: ToolResultOfTurn) =>
  holdsUntrustedContent(result.output) && !holdsNoPrivateText(result);
