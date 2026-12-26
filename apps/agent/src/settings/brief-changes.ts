import { DateTime, Effect, Option } from "effect";

import { ToolFailed } from "../model-gateway/tool-failed.ts";
import type { WorkCall } from "../personal-agent/recorded-tool.ts";
import type { UndoInverse } from "../receipt/undo-inverse.ts";
import { briefPrompt } from "../schedule/brief-prompt.ts";
import {
  createBrief,
  dailyBriefOf,
  ownerContentOf,
  setExtraBrief,
} from "../schedule/brief.ts";
import { sameScheduleFields } from "../schedule/schedule-edits.ts";
import type { Repeat, Schedule } from "../schedule/schedule.ts";
import { localTimeOf } from "../time/local-time.ts";
import { nextOccurrence } from "../time/next-occurrence.ts";
import type { DailyOrWeeklyRule } from "../time/recurrence-rule.ts";
import { settingsWith } from "./settings-names.ts";
import type { BriefMovingServices } from "./time-zone-setting.ts";

export const briefIsOffMessage = `The Brief is off, so its content was not changed. When the Owner wants a morning message, call ${settingsWith("brief")} and on as brief first, and then change the content.`;

export const noExtraBriefInPauseMessage = `No extra Brief was set, because the Owner paused all work that you start by yourself, and that holds each Brief. Tell the Owner this, and offer to resume it with ${settingsWith("own_work")}.`;

export interface BriefSettingServices extends BriefMovingServices {
  readonly ownerTimeZone: Effect.Effect<Option.Option<DateTime.TimeZone.Named>>;
}

const isOn = (brief: Schedule) => brief.state === "active";

const shownBrief = (
  brief: Schedule | undefined,
  timeZone: DateTime.TimeZone.Named
) => {
  if (brief === undefined) {
    return { brief: "off" as const };
  }
  const zone = brief.repeat?.timeZone ?? timeZone;
  return {
    brief: isOn(brief) ? ("on" as const) : ("off" as const),
    repeats: brief.repeat?.rule ?? null,
    ...(isOn(brief) ? { next: localTimeOf(brief.nextDueAt, zone) } : {}),
    timeZone: DateTime.zoneToString(zone),
    content: ownerContentOf(brief) ?? "the usual content",
  };
};

export const makeBriefWork = (
  services: BriefSettingServices,
  timeZone: DateTime.TimeZone.Named
) => {
  const { schedules, undos, preferences, defaultQuietHours, eventId } =
    services;

  const recordUndo = ({ toolCallId }: WorkCall, inverse: UndoInverse) =>
    undos.record({ eventId, toolCallId, inverse }).pipe(Effect.orDie);

  const currentBrief = dailyBriefOf(services).pipe(
    Effect.map(Option.getOrUndefined)
  );

  const read = currentBrief.pipe(
    Effect.map((brief) => ({ ...shownBrief(brief, timeZone), changed: false }))
  );

  const changed = (brief: Schedule) => ({
    ...shownBrief(brief, timeZone),
    changed: true,
  });

  const turnOff = Effect.fnUntraced(function* turnOff(call: WorkCall) {
    const brief = yield* currentBrief;
    const cancelled =
      brief === undefined
        ? Option.none<Schedule>()
        : yield* schedules.cancel({ scheduleId: brief.scheduleId, eventId });
    if (Option.isNone(cancelled)) {
      return yield* read;
    }
    yield* recordUndo(call, {
      _tag: "RestoreSchedule",
      scheduleId: cancelled.value.scheduleId,
      cancelledAt: DateTime.formatIso(cancelled.value.changedAt),
      kind: "Brief",
    });
    return changed(cancelled.value);
  });

  const repeatWith = Effect.fnUntraced(function* repeatWith(
    rule: DailyOrWeeklyRule | undefined,
    brief: Schedule | undefined
  ) {
    const { quietHours } = yield* preferences.quietHours(defaultQuietHours);
    return {
      rule: rule ??
        brief?.repeat?.rule ?? { _tag: "Daily", time: quietHours.end },
      timeZone,
    } satisfies Repeat;
  });

  const startBrief = Effect.fnUntraced(function* startBrief(
    brief: Schedule | undefined,
    repeat: Repeat,
    call: WorkCall
  ) {
    const started =
      brief === undefined
        ? yield* createBrief(services, { repeat, eventId })
        : Option.getOrUndefined(
            yield* schedules.startAgain({
              scheduleId: brief.scheduleId,
              dueAt: nextOccurrence(
                repeat.rule,
                yield* DateTime.now,
                repeat.timeZone
              ),
              repeat,
              eventId,
            })
          );
    if (started === undefined) {
      return yield* read;
    }
    yield* recordUndo(call, {
      _tag: "CancelSchedule",
      scheduleId: started.scheduleId,
      changedAt: DateTime.formatIso(started.changedAt),
    });
    return changed(started);
  });

  const editBrief = Effect.fnUntraced(function* editBrief(
    { scheduleId }: Schedule,
    change: Pick<
      Parameters<typeof schedules.change>[0],
      "action" | "promptOrigin" | "dueAt" | "repeat"
    >,
    call: WorkCall
  ) {
    const earlier = yield* schedules.storedFieldsOf(scheduleId);
    const edited = yield* schedules.change({ scheduleId, eventId, ...change });
    const after = yield* schedules.storedFieldsOf(scheduleId);
    if (
      Option.isNone(edited) ||
      Option.isNone(earlier) ||
      Option.isNone(after) ||
      sameScheduleFields(earlier.value.fields, after.value.fields)
    ) {
      return yield* read;
    }
    yield* recordUndo(call, {
      _tag: "RestoreScheduleEdit",
      scheduleId,
      earlier: earlier.value.fields,
      after: after.value.fields,
      changedAt: after.value.changedAt,
    });
    return changed(edited.value);
  });

  const turnOn = Effect.fnUntraced(function* turnOn(
    rule: DailyOrWeeklyRule | undefined,
    call: WorkCall
  ) {
    const brief = yield* currentBrief;
    const repeat = yield* repeatWith(rule, brief);
    if (brief === undefined || !isOn(brief)) {
      return yield* startBrief(brief, repeat, call);
    }
    if (rule === undefined && brief.repeat !== undefined) {
      return yield* read;
    }
    return yield* editBrief(
      brief,
      {
        dueAt: nextOccurrence(repeat.rule, yield* DateTime.now, timeZone),
        repeat,
      },
      call
    );
  });

  const setContent = Effect.fnUntraced(function* setContent(
    content: string | undefined,
    call: WorkCall
  ) {
    const brief = yield* currentBrief;
    if (brief === undefined || !isOn(brief)) {
      return yield* new ToolFailed({ message: briefIsOffMessage });
    }
    return yield* editBrief(
      brief,
      {
        action: { _tag: "RunPrompt", prompt: content ?? briefPrompt },
        promptOrigin: content === undefined ? "code" : "owner_asked",
      },
      call
    );
  });

  const setExtra = Effect.fnUntraced(function* setExtra(
    dueAt: DateTime.Utc,
    call: WorkCall
  ) {
    const { mode } = yield* preferences.ownWork;
    if (mode === "paused") {
      return yield* new ToolFailed({ message: noExtraBriefInPauseMessage });
    }
    const extra = yield* setExtraBrief(services, { dueAt, eventId });
    yield* recordUndo(call, {
      _tag: "CancelSchedule",
      scheduleId: extra.scheduleId,
      changedAt: DateTime.formatIso(extra.changedAt),
    });
    return {
      extraBrief: localTimeOf(extra.nextDueAt, timeZone),
      dailyBrief: shownBrief(yield* currentBrief, timeZone),
      changed: true,
    };
  });

  return { read, turnOff, turnOn, setContent, setExtra };
};
