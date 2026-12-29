import { captureNoteTool } from "../notes/capture-note-tool.ts";
import { closeOpenLoopTool } from "../notes/close-open-loop-tool.ts";
import { listLinkedNotesTool } from "../notes/list-linked-notes-tool.ts";
import { listOpenLoopsTool } from "../notes/list-open-loops-tool.ts";
import { notesToolName } from "../notes/notes-tool-names.ts";
import type { NoteOp } from "../notes/notes-tool-names.ts";
import { searchNotesTool } from "../notes/search-notes-tool.ts";
import { updateNoteTool } from "../notes/update-note-tool.ts";
import { ownerWordsOfTurn } from "../personal-agent/burst.ts";
import { noteSourceOfJob } from "../personal-agent/note-source-of-job.ts";
import { noteServicesOf, scheduleServicesOf } from "./run-services.ts";
import type { JoinedToolDeclaration, ToolRun } from "./tool-declaration.ts";

const noteOriginOf = ({ burst, jobId, services }: ToolRun) => ({
  burst,
  ...(jobId === undefined
    ? {}
    : { sourceWithNoBurst: noteSourceOfJob(services, jobId) }),
});

export const notesTool: JoinedToolDeclaration<NoteOp> = {
  name: notesToolName,
  about:
    "Keep, find, and change the Owner's Notes: facts, tasks, texts, and links. A Note that is something to do or to come back to has an Open Loop. Take each Note id from an earlier result.",
  ability: {
    group: "Notes",
    hint: "Keep, find, link, and change Notes, and open, list, and close their Open Loops.",
    core: true,
  },
  operations: [
    {
      op: "search",
      facts: { reads: ["Notes"], changes: [] },
      offerable: true,
      make: (run) => searchNotesTool(noteServicesOf(run), run.eventId),
    },
    {
      op: "open_loops",
      facts: { reads: ["Notes"], changes: [] },
      offerable: true,
      make: (run) => listOpenLoopsTool(noteServicesOf(run), run.eventId),
    },
    {
      op: "linked",
      facts: { reads: ["Notes"], changes: [] },
      offerable: true,
      make: (run) => listLinkedNotesTool(noteServicesOf(run), run.eventId),
    },
    {
      op: "add",
      facts: { reads: ["Notes"], changes: ["new Notes"] },
      offerable: true,
      make: (run) =>
        captureNoteTool(noteServicesOf(run), noteOriginOf(run), run.eventId),
    },
    {
      op: "change",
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
      op: "close_loop",
      facts: { reads: ["Notes"], changes: ["Open Loops"] },
      offerable: true,
      make: (run) =>
        closeOpenLoopTool(
          {
            ...noteServicesOf(run),
            turnOrigin: scheduleServicesOf(run).turnOrigin,
          },
          run.eventId
        ),
    },
  ],
};
