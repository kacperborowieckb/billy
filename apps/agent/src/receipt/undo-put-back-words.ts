import { entryChangeKindOf } from "../routine/entry-state.ts";
import type { RecordedUndo } from "./change-undos.ts";

export const undoPutBackWords = [
  "Schedule cancelled",
  "Reminder put back",
  "Scheduled Task put back",
  "Schedule put back",
  "Time zone put back",
  "Profile put back",
  "Open Loop opened again",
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
  "Style rules put back",
  "Routine removed",
  "Routine put back",
  "Coaching put back",
  "Goal Plan ended",
  "Goal Plan put back",
  "Service change reversed",
] as const;

const putBackWordsOfPreference = {
  quiet_hours: "Quiet Hours put back",
  proactive_message_budget: "Budget put back",
  identity_preset: "Identity Preset put back",
  muted_proactive_messages: "Mute put back",
  own_work: "Own work put back",
} as const;

const putBackWordsOfEntryChange = {
  logged: "Log removed",
  deleted: "Entry put back",
  corrected: "Correction removed",
  confirmed: "Log back to draft",
} as const;

export const putBackWordsOf = ({
  inverse,
}: RecordedUndo): (typeof undoPutBackWords)[number] => {
  switch (inverse._tag) {
    case "CancelSchedule": {
      return "Schedule cancelled";
    }
    case "RestoreSchedule": {
      return `${inverse.kind} put back`;
    }
    case "RestoreScheduleEdit": {
      return "Schedule put back";
    }
    case "RestoreTimeZone": {
      return "Time zone put back";
    }
    case "RestoreProfileEntry": {
      return "Profile put back";
    }
    case "ReopenOpenLoop": {
      return "Open Loop opened again";
    }
    case "RestoreNote": {
      return "Note put back";
    }
    case "RemoveNote": {
      return "Note removed";
    }
    case "RestoreReplacedNote": {
      return "Note put back";
    }
    case "RemoveFollowUpHabit": {
      return "Follow-up Habit removed";
    }
    case "RestoreEntries": {
      return putBackWordsOfEntryChange[entryChangeKindOf(inverse.changes)];
    }
    case "RestorePreference": {
      return putBackWordsOfPreference[inverse.key];
    }
    case "RestoreStyleRules": {
      return "Style rules put back";
    }
    case "DeleteRoutine": {
      return "Routine removed";
    }
    case "RestoreRoutine": {
      return "Routine put back";
    }
    case "RestoreGoalPlan": {
      return inverse.earlier.state === "ended"
        ? "Goal Plan ended"
        : "Goal Plan put back";
    }
    case "RestoreCoaching": {
      return "Coaching put back";
    }
    case "ReverseServiceChange": {
      return "Service change reversed";
    }
    default: {
      return inverse satisfies never;
    }
  }
};
