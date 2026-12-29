import { Effect, Schema } from "effect";

import { targetArguments } from "../approval/deciding-values.ts";
import { ownerTurnOnlyReason } from "../approval/tool-gate.ts";
import {
  contactDetailNames as everyContactDetailName,
  contactDetailWords,
} from "../contact-details/contact-detail-names.ts";
import { fileRecordsOf } from "../file/file-records.ts";
import type { Files } from "../file/files.ts";
import { goalPlanRecordsOf } from "../goal-plan/goal-plan-records.ts";
import type { GoalPlans } from "../goal-plan/goal-plans.ts";
import { goalsWith } from "../goal-plan/goals-tool-names.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import type { AgentTool } from "../model-gateway/agent-tool.ts";
import { noteRecordsOf } from "../notes/note-records.ts";
import { notesWith } from "../notes/notes-tool-names.ts";
import type { Notes } from "../notes/notes.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type { RecordedToolServices } from "../personal-agent/recorded-tool.ts";
import { profileRecordsOf } from "../profile/profile-records.ts";
import type { Profile } from "../profile/profile.ts";
import { routineRecordsOf } from "../routine/routine-records.ts";
import type { Routines } from "../routine/routines.ts";
import type { Triggers } from "../trigger/triggers.ts";
import { watchRecordsOf } from "../trigger/watch-records.ts";
import { maxPlannedNotes } from "./forget-plan.ts";
import type { ForgetPlans } from "./forget-plans.ts";
import { forgetPlanExpiryMinutes } from "./forget-preview-text.ts";
import type { ForgetScopeRefused } from "./forget-scope.ts";

export const forgetPreviewToolName = "forget_preview";

export const maxPickedProfileEntries = 50;

export const maxPickedRoutines = 20;

export const maxPickedFiles = 20;

export const maxPickedWatches = 20;

export const maxPickedGoalPlans = 20;

const IdListSchema = (maxLength: number, description: string) =>
  Schema.Array(Schema.String.pipe(Schema.check(Schema.isPattern(/\S/u)))).pipe(
    Schema.check(Schema.isMaxLength(maxLength)),
    Schema.annotate({ description })
  );

const ForgetPreviewInput = Schema.Struct({
  noteIds: IdListSchema(
    maxPlannedNotes,
    `Ids of the Notes to forget, from ${notesWith("search")}.`
  ),
  profileEntryIds: IdListSchema(
    maxPickedProfileEntries,
    "Ids of the Profile entries to forget, from the Owner Context Block. Use [] when none."
  ),
  contactDetailNames: Schema.optionalKey(
    Schema.Array(Schema.Literals(everyContactDetailName)).pipe(
      Schema.annotate({
        description:
          "Names of the Contact Details to forget. Each goes with every earlier value, and with each fact of the Profile that holds one.",
      })
    )
  ),
  routineIds: Schema.optionalKey(
    IdListSchema(
      maxPickedRoutines,
      "Ids of the Routines to forget, from the Owner Context Block. A Routine goes with its Trackers, logged days, and check-in."
    )
  ),
  fileIds: Schema.optionalKey(
    IdListSchema(
      maxPickedFiles,
      "Ids of the Files to forget. A File goes with its original, its text, and what was made from that text."
    )
  ),
  watchIds: Schema.optionalKey(
    IdListSchema(
      maxPickedWatches,
      "Ids of the watches to forget, from the triggers tool: call list with includeStopped true. A watch goes with everything that it stored."
    )
  ),
  goalPlanIds: Schema.optionalKey(
    IdListSchema(
      maxPickedGoalPlans,
      `Ids of the goal plans to forget, from ${goalsWith("list")}. When the Profile also holds the goal, pick its Profile entry too.`
    )
  ),
});

export const nothingPickedMessage =
  "No preview was made, and nothing waits for the Owner. Pick at least one record, then call forget_preview again.";

export const unknownIdsMessage =
  "No preview was made, and nothing waits for the Owner. One of the ids is not a stored record, or no value of a Contact Detail is kept. Search again and use the ids that the search returns.";

export const tooManyMessage = `No preview was made, and nothing waits for the Owner. The set is too big. A Forget covers at most 50 Notes and 200 Turns. Ask the Owner for a narrower scope.`;

export const previewNotMadeMessage =
  "The preview could not be made, and nothing waits for the Owner. Tell the Owner that you could not prepare it.";

const refusalMessages: Readonly<Record<ForgetScopeRefused["reason"], string>> =
  {
    nothing_picked: nothingPickedMessage,
    unknown_ids: unknownIdsMessage,
    too_many: tooManyMessage,
  };

export const previewWaitsNotice = `Code made the preview from stored data. The Owner gets it with an Approve and a Reject button after your reply, and it expires in ${forgetPlanExpiryMinutes} minutes. Nothing is deleted before the tap. Say in one short line what you picked, never repeat the preview, and never say that anything is deleted.`;

export interface ForgetPreviewToolServices extends RecordedToolServices {
  readonly forgetPlans: ForgetPlans["Service"];
  readonly notes: Notes["Service"];
  readonly profile: Profile["Service"];
  readonly routines: Routines["Service"];
  readonly files: Files["Service"];
  readonly triggers: Triggers["Service"];
  readonly goalPlans: GoalPlans["Service"];
  readonly inOwnerMessageTurn: boolean;
}

const turnRefusal = Effect.fail(
  new ToolFailed({ message: ownerTurnOnlyReason })
);

export const forgetPreviewTool = ({
  forgetPlans,
  notes,
  profile,
  routines,
  files,
  triggers,
  goalPlans,
  inOwnerMessageTurn,
  ...recording
}: ForgetPreviewToolServices): AgentTool => ({
  ...recordedTool(recording, {
    name: forgetPreviewToolName,
    ability: {
      group: "Forget",
      hint: "Forget for good what the Owner asks you to forget, delete, or erase: Notes, Profile entries, Contact Details, Routines, Files, watches, and goal plans.",
    },
    description:
      "Prepare a Forget of Notes, Profile entries, Contact Details, Routines, Files, watches, and goal plans that the Owner asked you to delete for good. Code expands the set and adds the copies in the chat history.",
    inputSchema: ForgetPreviewInput,
    callClass: "AlwaysAsk",
    ownerTap: "InTheRun",
    decidingValues: ({
      noteIds,
      profileEntryIds,
      contactDetailNames = [],
      routineIds = [],
      fileIds = [],
      watchIds = [],
      goalPlanIds = [],
    }) =>
      Effect.all([
        noteRecordsOf(notes),
        profileRecordsOf(profile),
        routineRecordsOf(routines),
        fileRecordsOf(files),
        watchRecordsOf(triggers),
        goalPlanRecordsOf(goalPlans),
      ]).pipe(
        Effect.map(
          ([
            noteRecords,
            profileRecords,
            routineRecords,
            kept,
            watches,
            plans,
          ]) => [
            ...targetArguments("noteIds", noteIds, noteRecords),
            ...targetArguments(
              "profileEntryIds",
              profileEntryIds,
              profileRecords
            ),
            ...targetArguments(
              "contactDetailNames",
              contactDetailNames,
              everyContactDetailName.map((name) => ({
                recordId: name,
                labels: [contactDetailWords[name]],
              }))
            ),
            ...targetArguments("routineIds", routineIds, routineRecords),
            ...targetArguments("fileIds", fileIds, kept),
            ...targetArguments("watchIds", watchIds, watches),
            ...targetArguments("goalPlanIds", goalPlanIds, plans),
          ]
        )
      ),
    failureMessage: previewNotMadeMessage,
    work: (
      {
        noteIds,
        profileEntryIds,
        contactDetailNames = [],
        routineIds = [],
        fileIds = [],
        watchIds = [],
        goalPlanIds = [],
      },
      { toolCallId }
    ) =>
      inOwnerMessageTurn
        ? forgetPlans
            .preview({
              noteIds,
              profileEntryIds,
              contactDetailNames,
              routineIds,
              fileIds,
              triggerIds: watchIds,
              goalPlanIds,
              turnEventId: recording.eventId,
              toolCallId,
              trustLevel: "owner",
            })
            .pipe(
              Effect.map((previewed) => ({
                status: "preview_waits_for_tap",
                pendingApprovalId: previewed.pendingApprovalId,
                notes: previewed.noteCount,
                profileEntries: previewed.profileEntryCount,
                contactDetails: previewed.contactDetailCount,
                routines: previewed.routineCount,
                files: previewed.fileCount,
                watches: previewed.watchCount,
                goalPlans: previewed.goalPlanCount,
                turns: previewed.turnCount,
                cancelledSchedules: previewed.cancelledScheduleCount,
                replacedEarlierPreview: previewed.replacedEarlierPlan,
                notice: previewWaitsNotice,
              })),
              Effect.catchTag("ForgetScopeRefused", ({ reason }) =>
                Effect.fail(
                  new ToolFailed({ message: refusalMessages[reason] })
                )
              )
            )
        : turnRefusal,
  }),
  ownerTurnOnly: true,
});
