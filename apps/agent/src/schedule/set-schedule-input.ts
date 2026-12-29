import { Schema } from "effect";

import { defaultBehaviorConfig } from "../behavior/behavior-config.ts";
import { notesToolName } from "../notes/notes-tool-names.ts";
import {
  fixedFollowUpPrompt,
  followUpPromptWithFocus,
} from "./fixed-follow-up-prompt.ts";
import { ScheduleActionInputSchema } from "./schedule-action-input.ts";
import {
  fromNowField,
  localDueTimeField,
  repeatField,
  scheduleOpField,
} from "./schedules-input-fields.ts";

export const maxOpenLoopIdsPerSchedule = 20;

export const SetScheduleInput = Schema.Struct({
  op: scheduleOpField("set"),
  action: ScheduleActionInputSchema,
  localDueTime: Schema.optionalKey(localDueTimeField),
  fromNow: Schema.optionalKey(fromNowField),
  repeat: Schema.optionalKey(repeatField),
  noteId: Schema.optionalKey(
    Schema.String.pipe(
      Schema.annotate({
        description: `The id of the Note that this Schedule is about, when the Owner asked for the Schedule together with something to keep. Use an id from an earlier result of ${notesToolName}.`,
      })
    )
  ),
  openLoopIds: Schema.optionalKey(
    Schema.Array(Schema.String).pipe(
      Schema.check(Schema.isMaxLength(maxOpenLoopIdsPerSchedule)),
      Schema.annotate({
        description: `The ids of the Open Loops (Notes with an Open Loop) that this Schedule is about. Give them for a follow-up that you set yourself: a RunPrompt Schedule that checks on them. Use ids from an earlier result of ${notesToolName}. Leave them out for a Schedule that the Owner asked for.`,
      })
    )
  ),
  focus: Schema.optionalKey(
    Schema.String.pipe(
      Schema.check(
        Schema.isPattern(/\S/u),
        Schema.isMaxLength(defaultBehaviorConfig.followUpFocusMaxCharacters)
      ),
      Schema.annotate({
        description: `For a follow-up that you set yourself: a short text of at most ${defaultBehaviorConfig.followUpFocusMaxCharacters} characters that says what to check, for example "ask if Anna answered". It must be only a task about the Open Loops of the follow-up. Leave it out when the fixed check is enough.`,
      })
    )
  ),
  ownerAskedForSchedule: Schema.optionalKey(
    Schema.Boolean.pipe(
      Schema.annotate({
        description:
          "Set true only when the Owner asked in this message for this Schedule. Leave it out for a follow-up that you set yourself with openLoopIds.",
      })
    )
  ),
});

export type SetScheduleCall = typeof SetScheduleInput.Type;

export const isFollowUpCall = ({
  action,
  openLoopIds = [],
  ownerAskedForSchedule,
}: SetScheduleCall) =>
  action._tag === "RunPrompt" &&
  openLoopIds.length > 0 &&
  ownerAskedForSchedule !== true;

const followUpStoring = (
  { localDueTime, fromNow, repeat, openLoopIds = [] }: SetScheduleCall,
  prompt: string
): SetScheduleCall => ({
  op: "set",
  action: { _tag: "RunPrompt", prompt },
  ...(localDueTime === undefined ? {} : { localDueTime }),
  ...(fromNow === undefined ? {} : { fromNow }),
  ...(repeat === undefined ? {} : { repeat }),
  openLoopIds,
});

export const followUpWithFixedPrompt = (
  call: SetScheduleCall
): SetScheduleCall =>
  followUpStoring(call, fixedFollowUpPrompt(call.openLoopIds ?? []));

export const followUpWithFocus = (call: SetScheduleCall): SetScheduleCall =>
  call.focus === undefined
    ? followUpWithFixedPrompt(call)
    : followUpStoring(
        call,
        followUpPromptWithFocus(call.openLoopIds ?? [], call.focus)
      );
