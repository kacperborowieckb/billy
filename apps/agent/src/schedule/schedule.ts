import { DateTime, Option, Schema } from "effect";

import type { schedules } from "../personal-agent/storage-schema.ts";
import type {
  promptOrigins,
  scheduleSetBy,
  scheduleStates,
} from "../personal-agent/storage-values.ts";
import { RecurrenceRuleJsonSchema } from "../time/recurrence-rule.ts";
import type { RecurrenceRule } from "../time/recurrence-rule.ts";
import { namedTimeZone } from "../time/time-zone.ts";
import { actionOfColumns } from "./schedule-action.ts";
import type { ScheduleAction } from "./schedule-action.ts";

export interface Repeat {
  readonly rule: RecurrenceRule;
  readonly timeZone: DateTime.TimeZone.Named;
}

export interface Schedule {
  readonly scheduleId: string;
  readonly setBy: (typeof scheduleSetBy)[number];
  readonly action: ScheduleAction;
  readonly promptOrigin: (typeof promptOrigins)[number];
  readonly noteId: string | undefined;
  readonly openLoopIds: readonly string[];
  readonly nextDueAt: DateTime.Utc;
  readonly createdAt: DateTime.Utc;
  readonly changedAt: DateTime.Utc;
  readonly repeat: Repeat | undefined;
  readonly state: (typeof scheduleStates)[number];
}

export interface SetScheduleRequest {
  readonly action: ScheduleAction;
  readonly setBy: Schedule["setBy"];
  readonly noteId?: string | undefined;
  readonly openLoopIds?: readonly string[] | undefined;
  readonly dueAt: DateTime.Utc;
  readonly localTimeZone?: DateTime.TimeZone.Named | undefined;
  readonly repeat?: Repeat | undefined;
  readonly sourceEventId: string;
  readonly activeScheduledTaskLimit?: number | undefined;
  readonly activeAgentScheduleLimit?: number | undefined;
}

export interface ScheduleSet {
  readonly schedule: Schedule;
  readonly alreadySet: boolean;
}

export interface ScheduleChangeRequest {
  readonly scheduleId: string;
  readonly action?: ScheduleAction | undefined;
  readonly promptOrigin?: Schedule["promptOrigin"] | undefined;
  readonly dueAt?: DateTime.Utc | undefined;
  readonly localTimeZone?: DateTime.TimeZone.Named | undefined;
  readonly repeat?: Repeat | undefined;
  readonly eventId: string;
  readonly activeScheduledTaskLimit?: number | undefined;
}

export interface ScheduleStartAgainRequest {
  readonly scheduleId: string;
  readonly dueAt: DateTime.Utc;
  readonly repeat: Repeat;
  readonly eventId: string;
}

export interface ScheduleCancelRequest {
  readonly scheduleId: string;
  readonly eventId: string;
}

const decodeRule = Schema.decodeUnknownSync(RecurrenceRuleJsonSchema);

export const encodeRule = Schema.encodeSync(RecurrenceRuleJsonSchema);

const repeatOf = ({
  recurrence,
  recurrenceTimeZone,
}: typeof schedules.$inferSelect): Repeat | undefined => {
  if (recurrence === null || recurrenceTimeZone === null) {
    return undefined;
  }
  return {
    rule: decodeRule(recurrence),
    timeZone: Option.getOrThrowWith(
      namedTimeZone(recurrenceTimeZone),
      () => new Error("A stored Schedule has an unknown time zone")
    ),
  };
};

export const toSchedule = (
  row: typeof schedules.$inferSelect,
  openLoopIds: readonly string[] = []
): Schedule => ({
  scheduleId: row.scheduleId,
  setBy: row.setBy,
  action: actionOfColumns({ action: row.action, text: row.text }),
  promptOrigin: row.promptOrigin,
  noteId: row.noteId ?? undefined,
  openLoopIds,
  nextDueAt: DateTime.makeUnsafe(row.nextDueAt),
  createdAt: DateTime.makeUnsafe(row.createdAt),
  changedAt: DateTime.makeUnsafe(row.changedAt),
  repeat: repeatOf(row),
  state: row.state,
});

export const recurrenceValuesOf = (repeat: Repeat | undefined) => ({
  recurrence: repeat === undefined ? null : encodeRule(repeat.rule),
  recurrenceTimeZone:
    repeat === undefined ? null : DateTime.zoneToString(repeat.timeZone),
});

export const dueValuesOf = ({
  dueAt,
  localTimeZone,
  repeat,
}: Pick<SetScheduleRequest, "dueAt" | "localTimeZone" | "repeat">) => ({
  nextDueAt: DateTime.formatIso(dueAt),
  ...recurrenceValuesOf(repeat),
  localTimeZone:
    localTimeZone === undefined ? null : DateTime.zoneToString(localTimeZone),
});

const requestKeyActionOf = (action: ScheduleAction) => {
  switch (action._tag) {
    case "SendText": {
      return action.text;
    }
    case "RunPrompt": {
      return { prompt: action.prompt };
    }
    case "CheckIn": {
      return action.period === undefined
        ? { checkIn: action.routineId }
        : { checkIn: action.routineId, period: action.period };
    }
    case "Coach": {
      return { coach: true };
    }
    case "NightReview": {
      return { nightReview: true };
    }
    case "RunStoredScript": {
      return { storedScript: action.storedScriptId };
    }
    case "QuietLook": {
      return { quietLook: action.slot };
    }
    case "PlannedJob": {
      return { plannedJob: action.plannedJobId };
    }
    case "FirstLook": {
      return { firstLook: action.catalogIds };
    }
    default: {
      return action satisfies never;
    }
  }
};

export const requestKeyOf = ({
  action,
  dueAt,
  noteId,
  openLoopIds = [],
  repeat,
  setBy,
}: SetScheduleRequest) =>
  JSON.stringify([
    requestKeyActionOf(action),
    noteId ?? null,
    repeat === undefined
      ? [DateTime.formatIso(dueAt)]
      : [encodeRule(repeat.rule), DateTime.zoneToString(repeat.timeZone)],
    ...(openLoopIds.length === 0 ? [] : [[...new Set(openLoopIds)].toSorted()]),
    ...(setBy === "agent" ? ["agent"] : []),
  ]);

export const isStillSetAs = (stored: Schedule, request: SetScheduleRequest) =>
  stored.state === "active" &&
  requestKeyOf({
    ...stored,
    dueAt: stored.nextDueAt,
    sourceEventId: request.sourceEventId,
  }) === requestKeyOf(request);
