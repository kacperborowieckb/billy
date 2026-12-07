import type { JSONValue } from "ai";
import { DateTime } from "effect";

import { encodeRule } from "./schedule.ts";
import type { Schedule } from "./schedule.ts";

const dueStateOf = ({ nextDueAt, repeat }: Schedule): JSONValue =>
  repeat === undefined
    ? { once: DateTime.formatIso(nextDueAt) }
    : {
        rule: encodeRule(repeat.rule),
        timeZone: DateTime.zoneToString(repeat.timeZone),
      };

export const scheduleTargetState = (schedule: Schedule): JSONValue => ({
  scheduleId: schedule.scheduleId,
  state: schedule.state,
  action: { ...schedule.action },
  noteId: schedule.noteId ?? null,
  openLoopIds: [...schedule.openLoopIds],
  due: dueStateOf(schedule),
});
