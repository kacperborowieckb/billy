import { Effect, Option, Schema } from "effect";

import { runBrowserTaskToolName } from "../browser-task/browser-task-names.ts";
import { browserTaskTool } from "../browser-task/browser-task-tool.ts";
import type { BrowserTaskToolServices } from "../browser-task/browser-task-tool.ts";
import type { FileExtractor } from "../file/file-extractor.ts";
import { fileToolsFor } from "../file/file-tools.ts";
import {
  readFilePagesTool,
  readFilePagesToolName,
} from "../file/read-file-pages-tool.ts";
import { callMcpToolTool } from "../mcp/call-mcp-tool-tool.ts";
import { findMcpToolsTool } from "../mcp/find-mcp-tools-tool.ts";
import {
  callMcpToolToolName,
  findMcpToolsToolName,
} from "../mcp/mcp-tool-names.ts";
import { effectInputSchema } from "../model-gateway/agent-tool.ts";
import type { AgentTools } from "../model-gateway/agent-tool.ts";
import { outcomeTool } from "../model-gateway/outcome-tool.ts";
import type { Usage } from "../model-gateway/usage-ledger.ts";
import {
  listLinkedNotesTool,
  listLinkedNotesToolName,
} from "../notes/list-linked-notes-tool.ts";
import {
  listOpenLoopsTool,
  listOpenLoopsToolName,
} from "../notes/list-open-loops-tool.ts";
import type { NoteToolServices } from "../notes/note-tool-services.ts";
import type { TrustLevel } from "../notes/note.ts";
import {
  searchNotesTool,
  searchNotesToolName,
} from "../notes/search-notes-tool.ts";
import { readPageToolName } from "../page-read/page-read-names.ts";
import { readPageTool } from "../page-read/read-page-tool.ts";
import { mcpToolServicesOf } from "../personal-agent/mcp-tool-services-of.ts";
import type { OwnerMessageToolServices } from "../personal-agent/owner-message-tool-services.ts";
import { runScriptToolOf } from "../personal-agent/run-script-tool-of.ts";
import { scheduleToolServicesOf } from "../personal-agent/schedule-tool-services-of.ts";
import { OwnerPreferences } from "../preferences/owner-preferences.ts";
import {
  setScheduleTool,
  setScheduleToolName,
} from "../schedule/set-schedule-tool.ts";
import { ownerTimeZone } from "../time/owner-current-time.ts";
import { searchWebTool } from "../web-search/search-web-tool.ts";
import { searchWebToolName } from "../web-search/web-search-names.ts";
import { saveJobFileTool, saveJobFileToolName } from "./save-job-file-tool.ts";

export const keepWorkingToolName = "keep_working";

export const finishJobToolName = "finish_job";

export const KeepWorkingInputOf = (maxNotepadCharacters: number) =>
  Schema.Struct({
    notepad: Schema.String.pipe(
      Schema.check(Schema.isMaxLength(maxNotepadCharacters)),
      Schema.annotate({
        description: `Everything that the next step must know: what you found, with the ids of Notes and Files, and what is still to do. The next step sees only the goal and this notepad. At most ${maxNotepadCharacters} characters.`,
      })
    ),
  });

export const FinishJobInput = Schema.Struct({
  result: Schema.String.pipe(
    Schema.check(Schema.isMinLength(1)),
    Schema.annotate({
      description:
        "The result as the message that the Owner gets. Write it for the Owner, in the language of the words of the Owner in the goal, also when the pages that you read use a different language.",
    })
  ),
});

export type JobTurnToolServices = OwnerMessageToolServices & {
  readonly modelGateway: BrowserTaskToolServices["modelGateway"];
  readonly browserEngine: BrowserTaskToolServices["browserEngine"];
  readonly browserTaskQueue: BrowserTaskToolServices["browserTaskQueue"];
  readonly extractor: FileExtractor["Service"];
  readonly recordExtractUsage: (
    eventId: string,
    modelId: string,
    usage: Usage
  ) => Effect.Effect<void>;
};

export interface JobTurnScope {
  readonly jobId: string;
  readonly eventId: string;
  readonly deadlineAtMillis: number;
  readonly ownerWords: string;
  readonly trustLevel: () => TrustLevel;
  readonly isJobRunning: Effect.Effect<boolean>;
}

const ownerTimeZoneOf = ({
  behavior,
  preferences,
}: Pick<JobTurnToolServices, "behavior" | "preferences">) =>
  ownerTimeZone(behavior).pipe(
    Effect.provideService(OwnerPreferences, preferences),
    Effect.orDie
  );

const costLimitIsReached = ({ scriptRuns, behavior }: JobTurnToolServices) =>
  Effect.map(scriptRuns.reachedCostLimitOf(behavior), Option.isSome);

const recallToolsOf = (
  services: JobTurnToolServices,
  eventId: string
): AgentTools => {
  const { notes, undos, progress, redactor, files } = services;
  const timeZone = ownerTimeZoneOf(services);
  const noteServices: NoteToolServices = {
    notes,
    undos,
    progress,
    redactor,
    ownerTimeZone: timeZone,
  };
  return {
    [searchNotesToolName]: searchNotesTool(noteServices, eventId),
    [listLinkedNotesToolName]: listLinkedNotesTool(noteServices, eventId),
    [listOpenLoopsToolName]: listOpenLoopsTool(noteServices, eventId),
    ...fileToolsFor(
      { files, ownerTimeZone: timeZone, progress, redactor },
      eventId
    ),
    ...runScriptToolOf(eventId, services),
  };
};

const fileWorkToolsOf = (
  services: JobTurnToolServices,
  { jobId, eventId, trustLevel }: JobTurnScope
): AgentTools => ({
  [readFilePagesToolName]: readFilePagesTool(
    {
      files: services.files,
      extractor: services.extractor,
      reachedCostLimit: costLimitIsReached(services),
      recordExtractUsage: services.recordExtractUsage,
      progress: services.progress,
      redactor: services.redactor,
    },
    eventId
  ),
  [saveJobFileToolName]: saveJobFileTool(
    {
      files: services.files,
      jobId,
      trustLevel,
      maxCharacters: services.behavior.jobFileMaxCharacters,
      progress: services.progress,
      redactor: services.redactor,
    },
    eventId
  ),
});

const outsideReadToolsOf = (
  services: JobTurnToolServices,
  scope: JobTurnScope
): AgentTools => {
  const { eventId } = scope;
  const mcpServices = mcpToolServicesOf(services);
  return {
    [searchWebToolName]: searchWebTool(services, eventId),
    [readPageToolName]: readPageTool(services, eventId, "Deny"),
    [runBrowserTaskToolName]: browserTaskTool(
      {
        ...services,
        ownerTimeZone: ownerTimeZoneOf(services),
        reachedCostLimit: costLimitIsReached(services),
      },
      scope
    ),
    [findMcpToolsToolName]: findMcpToolsTool(mcpServices, eventId),
    [callMcpToolToolName]: callMcpToolTool(mcpServices, eventId, "SideSession"),
  };
};

const changeToolsOf = (
  services: JobTurnToolServices,
  eventId: string
): AgentTools => ({
  [setScheduleToolName]: setScheduleTool(
    scheduleToolServicesOf(services, "owner-message"),
    eventId
  ),
});

const outcomeToolsOf = ({ behavior }: JobTurnToolServices): AgentTools => ({
  [keepWorkingToolName]: outcomeTool({
    description: `End this step when the job needs more steps. Rewrite the notepad in full: the next step starts from the goal, this notepad, and the outcomes of the calls that waited for the Owner. When calls of this step wait for the Owner's tap, the next step starts after the Owner answers.`,
    inputSchema: effectInputSchema(
      KeepWorkingInputOf(behavior.jobNotepadMaxCharacters)
    ),
  }),
  [finishJobToolName]: outcomeTool({
    description:
      "End the job with its result. Code sends the result to the Owner as one message, with the card of the calls of this step that wait for the Owner's tap, and keeps the result as a File.",
    inputSchema: effectInputSchema(FinishJobInput),
  }),
});

export const jobTurnToolsOf = (
  services: JobTurnToolServices,
  scope: JobTurnScope
): AgentTools => ({
  ...recallToolsOf(services, scope.eventId),
  ...changeToolsOf(services, scope.eventId),
  ...fileWorkToolsOf(services, scope),
  ...outsideReadToolsOf(services, scope),
  ...outcomeToolsOf(services),
});
