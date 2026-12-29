import { Option, Schema } from "effect";

import {
  finishJobToolName,
  keepWorkingToolName,
} from "../background-job/job-turn-tools.ts";
import { readApprovedResultToolName } from "../background-job/read-approved-result-tool-name.ts";
import { saveJobFileToolName } from "../background-job/save-job-file-tool.ts";
import { startBackgroundJobToolName } from "../background-job/start-background-job-tool-name.ts";
import { waitUntilToolName } from "../background-job/wait-until-tool.ts";
import { billyPagesToolName } from "../billy-page/billy-page-values.ts";
import { showsOnlyTextOfItsJob } from "../billy-page/billy-pages-result-sources.ts";
import { runBrowserTaskToolName } from "../browser-task/browser-task-names.ts";
import { runScriptToolName } from "../code-mode/script-api.ts";
import { readFileToolName } from "../file/file-tool-names.ts";
import { readFilePagesToolName } from "../file/read-file-pages-tool-name.ts";
import { webJobTextIn } from "../file/web-job-text.ts";
import { startPartToolName } from "../job-part/part-values.ts";
import { holdsUntrustedContent } from "../notes/note.ts";
import { readPageToolName } from "../page-read/page-read-names.ts";
import { searchWebToolName } from "../web-search/web-search-names.ts";
import {
  isWorkLogFromPublicText,
  isWorkLogWithoutPrivateText,
} from "../work-log/work-log-output.ts";
import {
  logWorkToolName,
  readWorkLogToolName,
  workLogToolName,
} from "../work-log/work-log-values.ts";
import type { ToolResultOfTurn } from "./source-connections.ts";

const publicWebToolNames: ReadonlySet<string> = new Set([
  runBrowserTaskToolName,
  readPageToolName,
  searchWebToolName,
]);

const toolNamesWithNoStoredText: ReadonlySet<string> = new Set([
  ...publicWebToolNames,
  logWorkToolName,
  startBackgroundJobToolName,
  startPartToolName,
  saveJobFileToolName,
  readApprovedResultToolName,
  keepWorkingToolName,
  finishJobToolName,
  waitUntilToolName,
]);

const isFileMadeByJob = Schema.is(
  Schema.Struct({ madeByJob: Schema.Literal(true) })
);

const isScriptOverStoredOutsideText = Schema.is(
  Schema.Struct({ readStoredOutsideText: Schema.Literal(true) })
);

const holdsNoPrivateText = ({ toolName, input, output }: ToolResultOfTurn) => {
  if (toolName === billyPagesToolName) {
    return showsOnlyTextOfItsJob(input, output);
  }
  if (toolName === readFileToolName || toolName === readFilePagesToolName) {
    return !isFileMadeByJob(output) || Option.isSome(webJobTextIn(output));
  }
  if (toolName === runScriptToolName) {
    return !isScriptOverStoredOutsideText(output);
  }
  if (toolName === workLogToolName || toolName === readWorkLogToolName) {
    return isWorkLogWithoutPrivateText(output);
  }
  return (
    publicWebToolNames.has(toolName) || toolName === readApprovedResultToolName
  );
};

export const mayHoldPrivateTextOf = (result: ToolResultOfTurn) =>
  holdsUntrustedContent(result.output) && !holdsNoPrivateText(result);

export const knowsPrivateTextAfter = ({
  toolName,
  input,
  output,
}: ToolResultOfTurn) => {
  if (toolName === billyPagesToolName) {
    return !showsOnlyTextOfItsJob(input, output);
  }
  return toolName === readWorkLogToolName
    ? !isWorkLogFromPublicText(output)
    : !toolNamesWithNoStoredText.has(toolName);
};
