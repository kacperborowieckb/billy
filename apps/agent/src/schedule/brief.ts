import { DateTime, Effect, Option } from "effect";

import type { Journal } from "../journal/journal.ts";
import { nextOccurrence } from "../time/next-occurrence.ts";
import type { DailyOrWeeklyRule } from "../time/recurrence-rule.ts";
import { briefPrompt } from "./brief-prompt.ts";
import type { Repeat, Schedule } from "./schedule.ts";
import type { Schedules } from "./schedules.ts";

export interface BriefServices {
  readonly schedules: Schedules["Service"];
  readonly journal: Journal["Service"];
}

const scheduleIdsOfKind = (
  { journal }: Pick<BriefServices, "journal">,
  kind: "BriefCreated" | "ExtraBriefSet"
) =>
  Effect.suspend(() => journal.readOfKind(kind)).pipe(
    Effect.map((entries) =>
      entries.flatMap(({ record }) =>
        record._tag === kind ? [record.scheduleId] : []
      )
    )
  );

export const briefScheduleIdOf = (services: Pick<BriefServices, "journal">) =>
  scheduleIdsOfKind(services, "BriefCreated").pipe(
    Effect.map((scheduleIds) => Option.fromUndefinedOr(scheduleIds.at(-1)))
  );

export const extraBriefScheduleIdsOf = (
  services: Pick<BriefServices, "journal">
) =>
  scheduleIdsOfKind(services, "ExtraBriefSet").pipe(
    Effect.map(
      (scheduleIds): ReadonlySet<string> => new Set<string>(scheduleIds)
    )
  );

export const everyBriefScheduleIdOf = Effect.fnUntraced(
  function* everyBriefScheduleIdOf(services: Pick<BriefServices, "journal">) {
    const daily = yield* scheduleIdsOfKind(services, "BriefCreated");
    const extra = yield* scheduleIdsOfKind(services, "ExtraBriefSet");
    const all: ReadonlySet<string> = new Set([...daily, ...extra]);
    return all;
  }
);

export const isBriefMessage = Effect.fnUntraced(function* isBriefMessage(
  services: Pick<BriefServices, "journal">,
  eventId: string
) {
  const briefIds = yield* everyBriefScheduleIdOf(services);
  const entries = yield* services.journal.readForEvent(eventId);
  return entries.some(
    ({ record }) =>
      record._tag === "ScheduleFired" && briefIds.has(record.scheduleId)
  );
});

export const dailyBriefOf = Effect.fnUntraced(function* dailyBriefOf(
  services: BriefServices
) {
  const scheduleId = yield* briefScheduleIdOf(services);
  return Option.isNone(scheduleId)
    ? Option.none<Schedule>()
    : yield* services.schedules.byId(scheduleId.value);
});

export const activeBriefScheduleId = (services: BriefServices) =>
  dailyBriefOf(services).pipe(
    Effect.map((brief) =>
      brief.pipe(
        Option.filter(({ state }) => state === "active"),
        Option.map(({ scheduleId }) => scheduleId)
      )
    )
  );

export const ownerContentOf = ({ action, promptOrigin }: Schedule) =>
  action._tag === "RunPrompt" && promptOrigin === "owner_asked"
    ? action.prompt
    : undefined;

interface BriefMove {
  readonly oldEnd: string;
  readonly newEnd: string;
  readonly eventId: string;
}

export const moveBriefToNewQuietHoursEnd = Effect.fnUntraced(
  function* moveBriefToNewQuietHoursEnd(
    services: BriefServices,
    { oldEnd, newEnd, eventId }: BriefMove
  ) {
    const { schedules } = services;
    const brief = yield* dailyBriefOf(services);
    if (Option.isNone(brief) || oldEnd === newEnd) {
      return false;
    }
    const { scheduleId, state, repeat } = brief.value;
    if (
      state !== "active" ||
      repeat?.rule._tag !== "Daily" ||
      repeat.rule.time !== oldEnd
    ) {
      return false;
    }
    const rule: DailyOrWeeklyRule = { _tag: "Daily", time: newEnd };
    const moved = yield* schedules.change({
      scheduleId,
      dueAt: nextOccurrence(rule, yield* DateTime.now, repeat.timeZone),
      repeat: { rule, timeZone: repeat.timeZone },
      eventId,
    });
    return Option.isSome(moved);
  }
);

export const createBrief = Effect.fnUntraced(function* createBrief(
  { schedules, journal }: BriefServices,
  { repeat, eventId }: { readonly repeat: Repeat; readonly eventId: string }
) {
  const { schedule } = yield* schedules.set({
    action: { _tag: "RunPrompt", prompt: briefPrompt },
    setBy: "agent",
    dueAt: nextOccurrence(repeat.rule, yield* DateTime.now, repeat.timeZone),
    repeat,
    sourceEventId: eventId,
  });
  yield* journal.append({
    _tag: "BriefCreated",
    eventId,
    scheduleId: schedule.scheduleId,
  });
  return schedule;
});

interface BriefRequest {
  readonly timeZone: DateTime.TimeZone.Named;
  readonly localTime: string;
  readonly eventId: string;
}

export const ensureBrief = Effect.fnUntraced(function* ensureBrief(
  services: BriefServices,
  { timeZone, localTime, eventId }: BriefRequest
) {
  if (yield* services.journal.hasEntryOfKind("BriefCreated")) {
    return;
  }
  yield* createBrief(services, {
    repeat: { rule: { _tag: "Daily", time: localTime }, timeZone },
    eventId,
  });
});

export const setExtraBrief = Effect.fnUntraced(function* setExtraBrief(
  { schedules, journal }: BriefServices,
  { dueAt, eventId }: { readonly dueAt: DateTime.Utc; readonly eventId: string }
) {
  const { schedule } = yield* schedules.set({
    action: { _tag: "RunPrompt", prompt: briefPrompt },
    setBy: "agent",
    dueAt,
    sourceEventId: eventId,
  });
  const known = yield* extraBriefScheduleIdsOf({ journal });
  if (!known.has(schedule.scheduleId)) {
    yield* journal.append({
      _tag: "ExtraBriefSet",
      eventId,
      scheduleId: schedule.scheduleId,
    });
  }
  return schedule;
});
