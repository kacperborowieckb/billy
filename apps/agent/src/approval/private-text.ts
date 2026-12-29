import { Option, Schema } from "effect";

import {
  finishJobToolName,
  keepWorkingToolName,
} from "../background-job/job-turn-tools.ts";
import { readApprovedResultToolName } from "../background-job/read-approved-result-tool-name.ts";
import { startBackgroundJobToolName } from "../background-job/start-background-job-tool-name.ts";
import { waitUntilToolName } from "../background-job/wait-until-tool.ts";
import { billyPagesToolName } from "../billy-page/billy-page-values.ts";
import { showsOnlyTextOfItsJob } from "../billy-page/billy-pages-result-sources.ts";
import { runBrowserTaskToolName } from "../browser-task/browser-task-names.ts";
import { runScriptToolName } from "../code-mode/script-api.ts";
import { filesOperationKey } from "../file/file-tool-names.ts";
import { webJobTextIn } from "../file/web-job-text.ts";
import { startPartToolName } from "../job-part/part-values.ts";
import { holdsUntrustedContent } from "../notes/note.ts";
import { readPageToolName } from "../page-read/page-read-names.ts";
import { callKeyOf } from "../run-tools/call-names.ts";
import { searchWebToolName } from "../web-search/web-search-names.ts";
import {
  isWorkLogFromPublicText,
  isWorkLogWithoutPrivateText,
} from "../work-log/work-log-output.ts";
import { workLogOperationKey } from "../work-log/work-log-tool-names.ts";
import type { ToolResultOfTurn } from "./source-connections.ts";

const publicWebToolNames: ReadonlySet<string> = new Set([
  runBrowserTaskToolName,
  readPageToolName,
  searchWebToolName,
]);

const callKeysWithNoStoredText: ReadonlySet<string> = new Set([
  ...publicWebToolNames,
  workLogOperationKey("add"),
  startBackgroundJobToolName,
  startPartToolName,
  filesOperationKey("save"),
  readApprovedResultToolName,
  keepWorkingToolName,
  finishJobToolName,
  waitUntilToolName,
]);

const callKeysOfFileText: ReadonlySet<string> = new Set([
  filesOperationKey("read"),
  filesOperationKey("read_pages"),
]);

const callKeysOfWorkLogText: ReadonlySet<string> = new Set([
  workLogOperationKey("list"),
  workLogOperationKey("read"),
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
  const callKey = callKeyOf({ toolName, input });
  if (callKeysOfFileText.has(callKey)) {
    return !isFileMadeByJob(output) || Option.isSome(webJobTextIn(output));
  }
  if (toolName === runScriptToolName) {
    return !isScriptOverStoredOutsideText(output);
  }
  if (callKeysOfWorkLogText.has(callKey)) {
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
  const callKey = callKeyOf({ toolName, input });
  return callKey === workLogOperationKey("read")
    ? !isWorkLogFromPublicText(output)
    : !callKeysWithNoStoredText.has(callKey);
};
