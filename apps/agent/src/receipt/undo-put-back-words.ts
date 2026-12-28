import { deletedSeveralPages } from "../billy-page/page-delete.ts";
import { entryChangeKindOf } from "../routine/entry-state.ts";
import { cancelledSetNameOf } from "../schedule/cancelled-kinds.ts";
import type { RecordedUndo } from "./change-undos.ts";
import { reversesSeveral } from "./set-inverse.ts";

export const undoPutBackWords = [
  "Schedule cancelled",
  "Reminder put back",
  "Scheduled Task put back",
  "Brief put back",
  "Reminders put back",
  "Scheduled Tasks put back",
  "Schedules put back",
  "Schedule put back",
  "Time zone put back",
  "Profile put back",
  "Contact Detail put back",
  "Contact Detail removed",
  "Open Loop opened again",
  "Open Loops opened again",
  "Note put back",
  "Note removed",
  "Follow-up Habit removed",
  "Log removed",
  "Entry put back",
  "Correction removed",
  "Log back to draft",
  "Quiet Hours put back",
  "Budget put back",
  "Identity Preset put back",
  "Mute put back",
  "Own work put back",
  "Detail Level put back",
  "Style rules put back",
  "Routine removed",
  "Routine put back",
  "Coaching put back",
  "Goal Plan ended",
  "Goal Plan put back",
  "Planned Job put back",
  "Planned Job removed",
  "Page change put back",
  "Page put back",
  "Pages put back",
  "Work Log put back",
  "Service change reversed",
  "Waiting call stopped",
] as const;

const putBackWordsOfPreference = {
  quiet_hours: "Quiet Hours put back",
  proactive_message_budget: "Budget put back",
  identity_preset: "Identity Preset put back",
  muted_proactive_messages: "Mute put back",
  own_work: "Own work put back",
  detail_level: "Detail Level put back",
} as const;

const putBackWordsOfEntryChange = {
  logged: "Log removed",
  deleted: "Entry put back",
  corrected: "Correction removed",
  confirmed: "Log back to draft",
} as const;

const fixedPutBackWords = {
  CancelSchedule: "Schedule cancelled",
  RestoreScheduleEdit: "Schedule put back",
  RestoreTimeZone: "Time zone put back",
  RestoreProfileEntry: "Profile put back",
  RestoreNote: "Note put back",
  RemoveNote: "Note removed",
  RestoreReplacedNote: "Note put back",
  RemoveFollowUpHabit: "Follow-up Habit removed",
  RestoreStyleRules: "Style rules put back",
  DeleteRoutine: "Routine removed",
  RestoreRoutine: "Routine put back",
  RestorePageVersion: "Page change put back",
  RestoreWorkLogEntries: "Work Log put back",
  RestoreCoaching: "Coaching put back",
  ReverseServiceChange: "Service change reversed",
} as const;

export const putBackWordsOf = ({
  inverse,
}: RecordedUndo): (typeof undoPutBackWords)[number] => {
  switch (inverse._tag) {
    case "RestoreSchedule": {
      const { kind, more = [] } = inverse;
      return more.length === 0
        ? `${kind} put back`
        : `${cancelledSetNameOf([kind, ...more.map((part) => part.kind)])} put back`;
    }
    case "ReopenOpenLoop": {
      return reversesSeveral(inverse)
        ? "Open Loops opened again"
        : "Open Loop opened again";
    }
    case "RestoreEntries": {
      return putBackWordsOfEntryChange[entryChangeKindOf(inverse.changes)];
    }
    case "RestorePreference": {
      return putBackWordsOfPreference[inverse.key];
    }
    case "RestoreGoalPlan": {
      return inverse.earlier.state === "ended"
        ? "Goal Plan ended"
        : "Goal Plan put back";
    }
    case "RestoreContactDetail": {
      return inverse.endedId === undefined
        ? "Contact Detail removed"
        : "Contact Detail put back";
    }
    case "RestorePlannedJob": {
      return inverse.closedId === undefined
        ? "Planned Job removed"
        : "Planned Job put back";
    }
    case "RestorePage": {
      return deletedSeveralPages(inverse) ? "Pages put back" : "Page put back";
    }
    default: {
      return fixedPutBackWords[inverse._tag];
    }
  }
};
