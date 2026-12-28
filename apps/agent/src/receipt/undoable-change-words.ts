import type { restorablePreferenceKeys, UndoInverse } from "./undo-inverse.ts";

type UndoableChangeKind =
  | Exclude<UndoInverse["_tag"], "RestorePreference">
  | (typeof restorablePreferenceKeys)[number];

export const undoableChangeWords = {
  CancelSchedule: "a new Schedule",
  RestoreScheduleEdit: "a changed Schedule",
  RestoreSchedule: "cancelled Reminders or Scheduled Tasks",
  RemoveNote: "a new Note",
  RestoreNote: "an edit of a Note",
  RestoreReplacedNote: "a replaced Note",
  RemoveFollowUpHabit: "a Follow-up Habit",
  ReopenOpenLoop: "closed Open Loops",
  DeleteRoutine: "a new Routine",
  RestoreRoutine: "a changed, paused, held, or resumed Routine",
  RestoreGoalPlan:
    "a new, changed, paused, continued, or ended Goal Plan of a chat",
  RestorePlannedJob: "a change of a Planned Job",
  RestorePageVersion: "a change of a page",
  RestorePage: "deleted pages",
  RestoreEntries: "a log, correction, delete, or confirm of a Routine entry",
  RestoreWorkLogEntries: "a correction or a delete in a Work Log",
  RestoreCoaching: "a coaching change",
  RestoreProfileEntry: "Profile facts",
  RestoreContactDetail: "a new, changed, or deleted Contact Detail",
  RestoreStyleRules: "a change of the Learned Style Rules",
  RestoreTimeZone: "the time zone",
  quiet_hours: "Quiet Hours",
  proactive_message_budget: "the Budget",
  identity_preset: "the Identity Preset",
  muted_proactive_messages: "a mute or an unmute",
  own_work: "a pause or a resume of your own work",
  detail_level: "the Detail Level",
  ReverseServiceChange:
    "some writes in a connected service, such as a new calendar event",
} as const satisfies Record<UndoableChangeKind, string>;
