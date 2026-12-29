import { ownerWordsOfTurn } from "../personal-agent/burst.ts";
import {
  changeRoutineTool,
  logDraftEntriesTool,
} from "../routine/change-routine-tool.ts";
import { routineReadTools } from "../routine/routine-read-tools.ts";
import { routinesToolName } from "../routine/routine-tool-names.ts";
import type {
  RoutineChangeOp,
  RoutineOp,
  RoutineReadOp,
} from "../routine/routine-tool-names.ts";
import { routineServicesOf } from "./run-services.ts";
import type {
  JoinedToolDeclaration,
  OperationDeclaration,
} from "./tool-declaration.ts";

const read = (
  op: RoutineReadOp,
  hint: string
): OperationDeclaration<RoutineOp> => ({
  op,
  hint,
  facts: { reads: ["Routines"], changes: [] },
  offerable: true,
  make: (run) => routineReadTools[op](routineServicesOf(run), run.eventId),
});

const change = (
  op: RoutineChangeOp,
  hint: string
): OperationDeclaration<RoutineOp> => ({
  op,
  hint,
  facts: {
    reads: ["Routines"],
    changes: ["Routines", "draft Tracker entries"],
    needsOwner: "in the chat",
  },
  offerable: true,
  make: (run) =>
    changeRoutineTool(
      routineServicesOf(run),
      {
        eventId: run.eventId,
        words: {
          ownerWords: ownerWordsOfTurn(run.burst),
          logsOnlyDrafts: run.jobId !== undefined,
        },
      },
      op
    ),
});

export const routinesTool: JoinedToolDeclaration<RoutineOp> = {
  name: routinesToolName,
  about:
    "The Routines of the Owner: habits with a check-in, the entries logged for them, and exact numbers from code. Never compute numbers yourself.",
  ability: { group: "Routines" },
  operations: [
    read("list", "List the Routines."),
    read("describe", "See the streak and the week of a Routine."),
    read("entries", "List the logged entries."),
    read("query", "Get a number, such as a sum or an average."),
    read("cannot_compute", "Record a question that no query answers."),
    change("set_up", "Set up a habit that the Owner asks help with."),
    change("log", "Log what the Owner did."),
    change("correct", "Correct an entry."),
    change("delete_entry", "Delete an entry."),
    change("confirm", "Log drafts."),
    change("change", "Change a Routine."),
    change("pause", "Pause it."),
    change("hold", "Hold it up to a date."),
    change("resume", "Resume it."),
    change("coaching", "Set the Coaching Level."),
    {
      op: "log",
      hint: "Log entries as drafts.",
      facts: { reads: [], changes: ["draft Tracker entries"] },
      make: (run) => logDraftEntriesTool(routineServicesOf(run), run.eventId),
    },
  ],
};
