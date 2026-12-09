import { Effect, Schema } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { effectInputSchema } from "../model-gateway/agent-tool.ts";
import type { AgentTools } from "../model-gateway/agent-tool.ts";
import { outcomeTool } from "../model-gateway/outcome-tool.ts";
import {
  listLinkedNotesTool,
  listLinkedNotesToolName,
} from "../notes/list-linked-notes-tool.ts";
import {
  listOpenLoopsTool,
  listOpenLoopsToolName,
} from "../notes/list-open-loops-tool.ts";
import type { NoteToolServices } from "../notes/note-tool-services.ts";
import {
  searchNotesTool,
  searchNotesToolName,
} from "../notes/search-notes-tool.ts";
import { scheduleToolServicesOf } from "../personal-agent/schedule-tool-services-of.ts";
import { OwnerPreferences } from "../preferences/owner-preferences.ts";
import type { Schedules } from "../schedule/schedules.ts";
import {
  setScheduleTool,
  setScheduleToolName,
} from "../schedule/set-schedule-tool.ts";
import { ownerTimeZone } from "../time/owner-current-time.ts";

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
        "The result as the message that the Owner gets. Write it for the Owner, in the language of the goal.",
    })
  ),
});

export interface JobTurnToolServices extends Omit<
  NoteToolServices,
  "ownerTimeZone"
> {
  readonly preferences: OwnerPreferences["Service"];
  readonly schedules: Schedules["Service"];
  readonly behavior: BehaviorConfig;
}

const recallToolsOf = (
  {
    preferences,
    behavior,
    schedules: _schedules,
    ...services
  }: JobTurnToolServices,
  eventId: string
): AgentTools => {
  const noteServices: NoteToolServices = {
    ...services,
    ownerTimeZone: ownerTimeZone(behavior).pipe(
      Effect.provideService(OwnerPreferences, preferences),
      Effect.orDie
    ),
  };
  return {
    [searchNotesToolName]: searchNotesTool(noteServices, eventId),
    [listLinkedNotesToolName]: listLinkedNotesTool(noteServices, eventId),
    [listOpenLoopsToolName]: listOpenLoopsTool(noteServices, eventId),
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
      "End the job with its result. Code sends the result to the Owner as one message, with the card of the calls of this step that wait for the Owner's tap.",
    inputSchema: effectInputSchema(FinishJobInput),
  }),
});

export const jobTurnToolsOf = (
  services: JobTurnToolServices,
  eventId: string
): AgentTools => ({
  ...recallToolsOf(services, eventId),
  ...changeToolsOf(services, eventId),
  ...outcomeToolsOf(services),
});
