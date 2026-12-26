import { Option, Schema } from "effect";

import { billyPagesToolName } from "../billy-page/billy-page-values.ts";
import {
  deletedSeveralPages,
  pageIdsOfDelete,
} from "../billy-page/page-delete.ts";
import { contactDetailWords } from "../contact-details/contact-detail-names.ts";
import { contactDetailsToolName } from "../contact-details/contact-details-tool-name.ts";
import { goalPlanToolName } from "../goal-plan/goal-plan-tool-name.ts";
import { callMcpToolToolName } from "../mcp/mcp-tool-names.ts";
import { followUpHabitText } from "../night-review/follow-up-habit-words.ts";
import { captureNoteToolName } from "../notes/capture-note-tool.ts";
import { isSameOpenLoop } from "../notes/open-loop.ts";
import { updateNoteToolName } from "../notes/update-note-tool.ts";
import { OwnWorkModeSchema } from "../own-work/own-work-state.ts";
import { plannedJobsToolName } from "../planned-job/planned-job-values.ts";
import { IdentityPresetSchema } from "../preferences/identity-preset.ts";
import { ProactiveMessageBudgetSchema } from "../preferences/proactive-message-budget.ts";
import { ProactiveMutesSchema } from "../proactive/proactive-mutes.ts";
import { entryChangeKindOf } from "../routine/entry-state.ts";
import type { EntryChange } from "../routine/entry-state.ts";
import { changeRoutineToolName } from "../routine/routine-tool-names.ts";
import { changeScheduleToolName } from "../schedule/change-schedule-tool.ts";
import { meteredSettingOf } from "../settings/settings-names.ts";
import type { SettingOp } from "../settings/settings-names.ts";
import { learnStyleToolName } from "../style-writer/learn-style-tool-name.ts";
import { QuietHoursSchema, quietHoursText } from "../time/quiet-hours.ts";
import { TimeZoneNameSchema } from "../time/time-zone.ts";
import { workLogToolName } from "../work-log/work-log-values.ts";
import {
  cancelWordsOf,
  closeWordsOf,
  profileWordsOf,
} from "./reversed-set-words.ts";
import { serviceChangeText, spokenName } from "./service-change-text.ts";
import type { UndoInverse } from "./undo-inverse.ts";

type PreferenceInverse = Extract<UndoInverse, { _tag: "RestorePreference" }>;

type PreferenceKey = PreferenceInverse["key"];

export interface ReversedChangeWords {
  readonly tool: string;
  readonly change: string;
  readonly undo: string;
}

const settingOps = {
  quiet_hours: "quiet_hours",
  proactive_message_budget: "message_budget",
  identity_preset: "identity_preset",
  muted_proactive_messages: "mutes",
  own_work: "own_work",
} as const satisfies Record<PreferenceKey, SettingOp>;

const preferenceLabels = {
  quiet_hours: "Quiet Hours",
  proactive_message_budget: "Budget",
  identity_preset: "Identity Preset",
  muted_proactive_messages: "Mute",
  own_work: "Own work",
} as const satisfies Record<PreferenceKey, string>;

const noEarlierValueText = "the default";

const decodeQuietHours = Schema.decodeUnknownOption(
  Schema.fromJsonString(QuietHoursSchema)
);

const decodeMutes = Schema.decodeUnknownOption(
  Schema.fromJsonString(ProactiveMutesSchema)
);

const decodeBudget = Schema.decodeUnknownOption(
  Schema.fromJsonString(ProactiveMessageBudgetSchema)
);

const decodeIdentityPreset = Schema.decodeUnknownOption(
  Schema.fromJsonString(IdentityPresetSchema)
);

const decodeOwnWork = Schema.decodeUnknownOption(
  Schema.fromJsonString(OwnWorkModeSchema)
);

const coachingKeyWords = {
  coaching_level: "the Coaching Level",
  muted_coaching_signals: "the muted coaching kinds",
} as const;

const countedText = (count: number, one: string, many: string) =>
  `${count} ${count === 1 ? one : many}`;

const preferenceValueText = (key: PreferenceKey, stored: string) => {
  switch (key) {
    case "quiet_hours": {
      return decodeQuietHours(stored).pipe(Option.map(quietHoursText));
    }
    case "muted_proactive_messages": {
      return decodeMutes(stored).pipe(
        Option.map(
          ({ openLoopIds, kinds, goalPlanIds }) =>
            `${countedText(openLoopIds.length, "muted Open Loop", "muted Open Loops")} and ${countedText(kinds.length, "muted kind", "muted kinds")}${goalPlanIds.length === 0 ? "" : ` and ${countedText(goalPlanIds.length, "muted goal", "muted goals")}`}`
        )
      );
    }
    case "proactive_message_budget": {
      return decodeBudget(stored).pipe(Option.map(String));
    }
    case "identity_preset": {
      return decodeIdentityPreset(stored);
    }
    case "own_work": {
      return decodeOwnWork(stored);
    }
    default: {
      return key satisfies never;
    }
  }
};

export const earlierPreferenceText = ({ key, earlier }: PreferenceInverse) =>
  earlier === undefined
    ? noEarlierValueText
    : Option.getOrElse(
        preferenceValueText(key, earlier.value),
        () => "an earlier value"
      );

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
    tool: meteredSettingOf(settingOps[key]),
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
    tool: updateNoteToolName,
    change: `A Note was changed: ${parts}`,
    undo: `put the Note back as it was before the change of ${parts}`,
  };
};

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
  return { tool: changeRoutineToolName, ...words };
};

const goalPlanWordsOf = (
  inverse: Extract<UndoInverse, { readonly _tag: "RestoreGoalPlan" }>
): ReversedChangeWords => ({
  tool: goalPlanToolName,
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
      tool: plannedJobsToolName,
      change: "A Planned Job was stopped",
      undo: "put the Planned Job back",
    };
  }
  return closedId === undefined
    ? {
        tool: plannedJobsToolName,
        change: "A Planned Job was made",
        undo: "remove the Planned Job",
      }
    : {
        tool: plannedJobsToolName,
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
      tool: workLogToolName,
      change: `${earlier.length} entries of a Work Log were deleted`,
      undo: `put the ${earlier.length} deleted entries of the Work Log back`,
    };
  }
  const done = correctedAt === undefined ? "deleted" : "corrected";
  return {
    tool: workLogToolName,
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
    tool: "set_schedule",
    change: "A Schedule was set",
    undo: "cancel the Schedule that was set",
  },
  RestoreScheduleEdit: {
    tool: changeScheduleToolName,
    change: "A Schedule was changed",
    undo: "put the Schedule back as it was before the change",
  },
  RemoveNote: {
    tool: captureNoteToolName,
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
    tool: changeRoutineToolName,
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
        tool: changeRoutineToolName,
        change: `Coaching changed: ${inverse.restores.map(({ key }) => coachingKeyWords[key]).join(" and ")}`,
        undo: "put the coaching back as it was",
      };
    }
    case "RestoreRoutine": {
      return {
        tool: changeRoutineToolName,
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
