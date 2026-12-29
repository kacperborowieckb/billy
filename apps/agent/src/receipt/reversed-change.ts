import { Option, Schema } from "effect";

import { billyPagesToolName } from "../billy-page/billy-page-values.ts";
import {
  deletedSeveralPages,
  pageIdsOfDelete,
} from "../billy-page/page-delete.ts";
import { contactDetailWords } from "../contact-details/contact-detail-names.ts";
import { contactDetailsToolName } from "../contact-details/contact-details-tool-name.ts";
import {
  goalsOperationKey,
  goalsToolName,
} from "../goal-plan/goals-tool-names.ts";
import { callMcpToolToolName } from "../mcp/mcp-tool-names.ts";
import { followUpHabitText } from "../night-review/follow-up-habit-words.ts";
import { notesOperationKey } from "../notes/notes-tool-names.ts";
import { isSameOpenLoop } from "../notes/open-loop.ts";
import { entryChangeKindOf } from "../routine/entry-state.ts";
import type { EntryChange } from "../routine/entry-state.ts";
import {
  routinesOperationKey,
  routinesToolName,
} from "../routine/routine-tool-names.ts";
import type { RoutineOp } from "../routine/routine-tool-names.ts";
import { schedulesOperationKey } from "../schedule/schedules-tool-names.ts";
import { meteredSettingOf } from "../settings/settings-names.ts";
import { learnStyleToolName } from "../style-writer/learn-style-tool-name.ts";
import { TimeZoneNameSchema } from "../time/time-zone.ts";
import { workLogOperationKey } from "../work-log/work-log-tool-names.ts";
import {
  earlierPreferenceText,
  noEarlierValueText,
  preferenceLabels,
  preferenceValueText,
  settingOpOfPreference,
} from "./reversed-preference.ts";
import type { PreferenceInverse } from "./reversed-preference.ts";
import {
  cancelWordsOf,
  closeWordsOf,
  profileWordsOf,
} from "./reversed-set-words.ts";
import { serviceChangeText, spokenName } from "./service-change-text.ts";
import type { UndoInverse } from "./undo-inverse.ts";

export interface ReversedChangeWords {
  readonly tool: string;
  readonly change: string;
  readonly undo: string;
}

const coachingKeyWords = {
  coaching_level: "the Coaching Level",
  muted_coaching_signals: "the muted coaching kinds",
} as const;

const countedText = (count: number, one: string, many: string) =>
  `${count} ${count === 1 ? one : many}`;

const decodeTimeZone = Schema.decodeUnknownOption(
  Schema.fromJsonString(TimeZoneNameSchema)
);

export const earlierTimeZoneText = ({
  earlier,
}: Extract<UndoInverse, { _tag: "RestoreTimeZone" }>) =>
  earlier === undefined
    ? noEarlierValueText
    : Option.getOrElse(decodeTimeZone(earlier.value), () => "an earlier value");

const preferenceWordsOf = (inverse: PreferenceInverse): ReversedChangeWords => {
  const { key, after } = inverse;
  const label = preferenceLabels[key];
  const afterText = Option.getOrElse(
    preferenceValueText(key, after.value),
    () => "a value that changed"
  );
  const earlierText = earlierPreferenceText(inverse);
  return {
    tool: meteredSettingOf(settingOpOfPreference[key]),
    change: `${label} changed from ${earlierText} to ${afterText}`,
    undo: `${label} ${afterText} → ${earlierText}`,
  };
};

type NoteInverse = Extract<UndoInverse, { _tag: "RestoreNote" }>;

const isOpenLoopEdited = ({ earlier, after }: NoteInverse) =>
  earlier.openLoop === undefined || after.openLoop === undefined
    ? earlier.openLoop !== after.openLoop
    : !isSameOpenLoop(earlier.openLoop, after.openLoop);

const noteWordsOf = (inverse: NoteInverse): ReversedChangeWords => {
  const { earlier, after, addedLinks, removedLinks } = inverse;
  const parts = [
    ...(earlier.text === after.text ? [] : ["its text"]),
    ...(addedLinks.length === 0
      ? []
      : [`${countedText(addedLinks.length, "link", "links")} added`]),
    ...(removedLinks.length === 0
      ? []
      : [`${countedText(removedLinks.length, "link", "links")} removed`]),
    ...(isOpenLoopEdited(inverse) ? ["its Open Loop"] : []),
  ].join(", ");
  return {
    tool: notesOperationKey("change"),
    change: `A Note was changed: ${parts}`,
    undo: `put the Note back as it was before the change of ${parts}`,
  };
};

const opOfEntryChange = {
  logged: "log",
  deleted: "delete_entry",
  corrected: "correct",
  confirmed: "confirm",
} as const satisfies Record<ReturnType<typeof entryChangeKindOf>, RoutineOp>;

const entryWordsOf = (changes: readonly EntryChange[]): ReversedChangeWords => {
  const entries = countedText(changes.length, "entry", "entries");
  const kind = entryChangeKindOf(changes);
  const words = {
    logged: {
      change: `A log added ${entries} to a Routine`,
      undo: `remove the ${entries} that were logged`,
    },
    deleted: {
      change: `A logged entry of a Routine was deleted`,
      undo: "put the deleted entry back",
    },
    corrected: {
      change: "A logged entry of a Routine was corrected",
      undo: "put the entry back as it was before the correction",
    },
    confirmed: {
      change: `A draft log of ${entries} was confirmed`,
      undo: `make the ${entries} drafts again`,
    },
  }[kind];
  return { tool: routinesOperationKey(opOfEntryChange[kind]), ...words };
};

const goalPlanWordsOf = (
  inverse: Extract<UndoInverse, { readonly _tag: "RestoreGoalPlan" }>
): ReversedChangeWords => ({
  tool: goalsToolName,
  change: `A Goal Plan was started or changed to version ${inverse.version}`,
  undo:
    inverse.earlier.state === "ended"
      ? "end the Goal Plan"
      : "put the Goal Plan back as it was before the change",
});

const plannedJobWordsOf = ({
  openedId,
  closedId,
}: Extract<
  UndoInverse,
  { readonly _tag: "RestorePlannedJob" }
>): ReversedChangeWords => {
  if (openedId === undefined) {
    return {
      tool: goalsOperationKey("stop_job"),
      change: "A Planned Job was stopped",
      undo: "put the Planned Job back",
    };
  }
  return closedId === undefined
    ? {
        tool: goalsOperationKey("plan_job"),
        change: "A Planned Job was made",
        undo: "remove the Planned Job",
      }
    : {
        tool: goalsToolName,
        change: "A Planned Job was changed or replaced",
        undo: "put the earlier Planned Job back",
      };
};

const contactDetailWordsOf = ({
  name,
  setId,
  endedId,
}: Extract<
  UndoInverse,
  { readonly _tag: "RestoreContactDetail" }
>): ReversedChangeWords => {
  const words = contactDetailWords[name];
  if (endedId === undefined) {
    return {
      tool: contactDetailsToolName,
      change: `The ${words} of the Owner was saved as a Contact Detail`,
      undo: `remove the saved ${words}`,
    };
  }
  return {
    tool: contactDetailsToolName,
    change: `The ${words} of the Owner was ${setId === undefined ? "deleted from the Contact Details" : "changed"}`,
    undo: `put the earlier ${words} back`,
  };
};

const workLogWordsOf = ({
  correctedAt,
  earlier,
}: Extract<
  UndoInverse,
  { readonly _tag: "RestoreWorkLogEntries" }
>): ReversedChangeWords => {
  if (earlier.length > 1) {
    return {
      tool: workLogOperationKey("delete"),
      change: `${earlier.length} entries of a Work Log were deleted`,
      undo: `put the ${earlier.length} deleted entries of the Work Log back`,
    };
  }
  const done = correctedAt === undefined ? "deleted" : "corrected";
  return {
    tool: workLogOperationKey(correctedAt === undefined ? "delete" : "correct"),
    change: `An entry of a Work Log was ${done}`,
    undo: `put the entry of the Work Log back as it was before it was ${done}`,
  };
};

const pageDeleteWordsOf = (
  inverse: Extract<UndoInverse, { readonly _tag: "RestorePage" }>
): ReversedChangeWords => {
  const { length } = pageIdsOfDelete(inverse);
  return deletedSeveralPages(inverse)
    ? {
        tool: billyPagesToolName,
        change: `${length} pages were deleted`,
        undo: `put the ${length} deleted pages back`,
      }
    : {
        tool: billyPagesToolName,
        change: "A page was deleted",
        undo: "put the deleted page back",
      };
};

const fixedChangeWords = {
  CancelSchedule: {
    tool: schedulesOperationKey("set"),
    change: "A Schedule was set",
    undo: "cancel the Schedule that was set",
  },
  RestoreScheduleEdit: {
    tool: schedulesOperationKey("change"),
    change: "A Schedule was changed",
    undo: "put the Schedule back as it was before the change",
  },
  RemoveNote: {
    tool: notesOperationKey("add"),
    change: "A new Note was kept",
    undo: "remove the new Note with its links and its Open Loop",
  },
  RestoreReplacedNote: {
    tool: "night_review",
    change: "A Note was replaced by another Note",
    undo: "bring the replaced Note back",
  },
  RestorePageVersion: {
    tool: billyPagesToolName,
    change: "A page was changed",
    undo: "put the page back as it was before the change",
  },
  DeleteRoutine: {
    tool: routinesOperationKey("set_up"),
    change: "A Routine was set up with a check-in",
    undo: "remove the Routine and cancel its check-in",
  },
} as const satisfies Partial<Record<UndoInverse["_tag"], ReversedChangeWords>>;

export const reversedChangeWordsOf = (
  inverse: UndoInverse
): ReversedChangeWords => {
  switch (inverse._tag) {
    case "RestoreSchedule": {
      return cancelWordsOf(inverse);
    }
    case "RestoreTimeZone": {
      const earlierText = earlierTimeZoneText(inverse);
      return {
        tool: meteredSettingOf("time_zone"),
        change: `The time zone changed from ${earlierText} to ${inverse.timeZone}`,
        undo: `time zone ${inverse.timeZone} → ${earlierText}`,
      };
    }
    case "RestoreProfileEntry": {
      return profileWordsOf(inverse);
    }
    case "RestoreContactDetail": {
      return contactDetailWordsOf(inverse);
    }
    case "ReopenOpenLoop": {
      return closeWordsOf(inverse);
    }
    case "RestoreNote": {
      return noteWordsOf(inverse);
    }
    case "RemoveFollowUpHabit": {
      return {
        tool: "night_review",
        change: `A Follow-up Habit was learned: ${followUpHabitText(inverse)}`,
        undo: `remove the Follow-up Habit "${followUpHabitText(inverse)}"`,
      };
    }
    case "RestoreEntries": {
      return entryWordsOf(inverse.changes);
    }
    case "RestorePreference": {
      return preferenceWordsOf(inverse);
    }
    case "RestoreCoaching": {
      return {
        tool: routinesOperationKey("coaching"),
        change: `Coaching changed: ${inverse.restores.map(({ key }) => coachingKeyWords[key]).join(" and ")}`,
        undo: "put the coaching back as it was",
      };
    }
    case "RestoreRoutine": {
      return {
        tool: routinesToolName,
        change: `A Routine was changed, paused, held, or resumed to version ${inverse.version}`,
        undo: `put the Routine back as it was in version ${inverse.earlier.version}`,
      };
    }
    case "RestoreGoalPlan": {
      return goalPlanWordsOf(inverse);
    }
    case "RestorePlannedJob": {
      return plannedJobWordsOf(inverse);
    }
    case "RestoreWorkLogEntries": {
      return workLogWordsOf(inverse);
    }
    case "RestorePage": {
      return pageDeleteWordsOf(inverse);
    }
    case "RestoreStyleRules": {
      return {
        tool: learnStyleToolName,
        change: `Style rules changed: ${countedText(inverse.removedAgain.length, "rule", "rules")} added and ${countedText(inverse.putBack.length, "rule", "rules")} removed`,
        undo: `remove ${countedText(inverse.removedAgain.length, "Style rule", "Style rules")} and put back ${countedText(inverse.putBack.length, "Style rule", "Style rules")}`,
      };
    }
    case "ReverseServiceChange": {
      const changedBy = spokenName(inverse.changedBy);
      return {
        tool: callMcpToolToolName,
        change: serviceChangeText(inverse.catalogId, inverse.changedBy),
        undo: `${spokenName(inverse.catalogId)}: ${spokenName(inverse.tool)}, to reverse ${changedBy}`,
      };
    }
    default: {
      return fixedChangeWords[inverse._tag];
    }
  }
};

export const undoApprovalSummaryOf = (inverse: UndoInverse) =>
  `Undo: ${reversedChangeWordsOf(inverse).undo}`;
