import { runScriptToolName } from "../code-mode/script-api.ts";
import {
  findFilesToolName,
  readFileToolName,
} from "../file/file-tool-names.ts";
import { findFilesTool } from "../file/find-files-tool.ts";
import { readFileTool } from "../file/read-file-tool.ts";
import {
  captureNoteTool,
  captureNoteToolName,
} from "../notes/capture-note-tool.ts";
import {
  closeOpenLoopTool,
  closeOpenLoopToolName,
} from "../notes/close-open-loop-tool.ts";
import {
  listLinkedNotesTool,
  listLinkedNotesToolName,
} from "../notes/list-linked-notes-tool.ts";
import {
  listOpenLoopsTool,
  listOpenLoopsToolName,
} from "../notes/list-open-loops-tool.ts";
import {
  searchNotesTool,
  searchNotesToolName,
} from "../notes/search-notes-tool.ts";
import {
  updateNoteTool,
  updateNoteToolName,
} from "../notes/update-note-tool.ts";
import { ownerWordsOfTurn } from "../personal-agent/burst.ts";
import { runScriptToolOf } from "../personal-agent/run-script-tool-of.ts";
import { changeRoutineTool } from "../routine/change-routine-tool.ts";
import {
  changeRoutineToolName,
  routinesToolName,
} from "../routine/routine-tool-names.ts";
import { routinesTool } from "../routine/routines-tool.ts";
import {
  cancelScheduleTool,
  cancelScheduleToolName,
} from "../schedule/cancel-schedule-tool.ts";
import {
  changeScheduleTool,
  changeScheduleToolName,
} from "../schedule/change-schedule-tool.ts";
import {
  listSchedulesTool,
  listSchedulesToolName,
} from "../schedule/list-schedules-tool.ts";
import {
  setScheduleTool,
  setScheduleToolName,
} from "../schedule/set-schedule-tool.ts";
import {
  fileServicesOf,
  noteServicesOf,
  routineServicesOf,
  scheduleServicesOf,
} from "./run-services.ts";
import type { ToolDeclaration } from "./tool-declaration.ts";

export const noteTools: readonly ToolDeclaration[] = [
  {
    name: captureNoteToolName,
    facts: {
      reads: ["Notes"],
      changes: ["new Notes"],
      needsOwner: "in the chat",
    },
    offerable: true,
    make: (run) => captureNoteTool(noteServicesOf(run), run.burst, run.eventId),
  },
  {
    name: updateNoteToolName,
    facts: {
      reads: ["Notes"],
      changes: ["kept Notes", "Open Loops"],
      needsOwner: "in the chat",
    },
    offerable: true,
    make: (run) =>
      updateNoteTool(
        noteServicesOf(run),
        ownerWordsOfTurn(run.burst),
        run.eventId
      ),
  },
  {
    name: closeOpenLoopToolName,
    facts: { reads: ["Notes"], changes: ["Open Loops"] },
    offerable: true,
    make: (run) => closeOpenLoopTool(noteServicesOf(run), run.eventId),
  },
  {
    name: searchNotesToolName,
    facts: { reads: ["Notes"], changes: [] },
    offerable: true,
    make: (run) => searchNotesTool(noteServicesOf(run), run.eventId),
  },
  {
    name: listLinkedNotesToolName,
    facts: { reads: ["Notes"], changes: [] },
    offerable: true,
    make: (run) => listLinkedNotesTool(noteServicesOf(run), run.eventId),
  },
  {
    name: listOpenLoopsToolName,
    facts: { reads: ["Notes"], changes: [] },
    offerable: true,
    make: (run) => listOpenLoopsTool(noteServicesOf(run), run.eventId),
  },
];

export const fileTools: readonly ToolDeclaration[] = [
  {
    name: findFilesToolName,
    facts: { reads: ["files"], changes: [] },
    offerable: true,
    make: (run) => findFilesTool(fileServicesOf(run), run.eventId),
  },
  {
    name: readFileToolName,
    facts: { reads: ["files"], changes: [] },
    offerable: true,
    make: (run) => readFileTool(fileServicesOf(run), run.eventId),
  },
];

export const scheduleTools: readonly ToolDeclaration[] = [
  {
    name: setScheduleToolName,
    facts: { reads: [], changes: ["new Schedules"] },
    offerable: true,
    make: (run) => setScheduleTool(scheduleServicesOf(run), run.eventId),
  },
  {
    name: listSchedulesToolName,
    facts: { reads: ["Schedules"], changes: [] },
    offerable: true,
    make: (run) => listSchedulesTool(scheduleServicesOf(run), run.eventId),
  },
  {
    name: changeScheduleToolName,
    facts: {
      reads: ["Schedules"],
      changes: ["kept Schedules"],
      needsOwner: "in the chat",
    },
    offerable: true,
    make: (run) => changeScheduleTool(scheduleServicesOf(run), run.eventId),
  },
  {
    name: cancelScheduleToolName,
    facts: {
      reads: ["Schedules"],
      changes: ["kept Schedules"],
      needsOwner: "in the chat",
    },
    offerable: true,
    make: (run) => cancelScheduleTool(scheduleServicesOf(run), run.eventId),
  },
];

export const routineTools: readonly ToolDeclaration[] = [
  {
    name: routinesToolName,
    facts: { reads: ["Routines"], changes: [] },
    offerable: true,
    make: (run) => routinesTool(routineServicesOf(run), run.eventId),
  },
  {
    name: changeRoutineToolName,
    facts: {
      reads: ["Routines"],
      changes: ["Routines", "draft Tracker entries"],
      needsOwner: "in the chat",
    },
    offerable: true,
    make: (run) =>
      changeRoutineTool(
        routineServicesOf(run),
        run.eventId,
        ownerWordsOfTurn(run.burst)
      ),
  },
];

export const scriptTools: readonly ToolDeclaration[] = [
  {
    name: runScriptToolName,
    facts: { reads: ["record queries"], changes: [] },
    make: ({ eventId, services }) => runScriptToolOf(eventId, services),
  },
];
