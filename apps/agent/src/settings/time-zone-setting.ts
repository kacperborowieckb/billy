import { Cause, DateTime, Effect, Option, Schema } from "effect";

import { textArgument } from "../approval/deciding-values.ts";
import type { Journal } from "../journal/journal.ts";
import { ToolFailed } from "../model-gateway/tool-failed.ts";
import { InvalidTimeZone } from "../preferences/invalid-time-zone.ts";
import { spokenChange } from "../receipt/spoken-change.ts";
import { sameTarget } from "../receipt/target-label.ts";
import { ensureBrief } from "../schedule/brief.ts";
import type { Schedules } from "../schedule/schedules.ts";
import type { QuietHours } from "../time/quiet-hours.ts";
import { namedTimeZone } from "../time/time-zone.ts";
import { failingWith } from "./setting.ts";
import type { Setting, SettingServices, SettingTarget } from "./setting.ts";

export const timeZoneNotChangedMessage =
  "The time zone was not changed. Tell the Owner that you could not change it.";

export interface BriefMovingServices extends SettingServices {
  readonly schedules: Schedules["Service"];
  readonly journal: Journal["Service"];
  readonly defaultQuietHours: QuietHours;
}

export const timeZoneFields = {
  timeZone: Schema.String.pipe(
    Schema.annotate({
      description:
        "With op time_zone: the IANA time zone name of the Owner, for example Europe/Warsaw or America/New_York. Derive it from the place where the Owner lives or from the name that they give.",
    })
  ),
};

const invalidTimeZoneMessage = (name: string) =>
  `${JSON.stringify(name)} is not an IANA time zone name. The time zone was not changed. Tell the Owner that you could not set it, and ask for their city or an IANA name such as Europe/Warsaw.`;

const failureMessageOf = (cause: Cause.Cause<unknown>) => {
  const error = Cause.findErrorOption(cause);
  if (Option.isSome(error) && error.value instanceof InvalidTimeZone) {
    return invalidTimeZoneMessage(error.value.name);
  }
  return timeZoneNotChangedMessage;
};

const requestedTimeZone = (
  name: string
): Effect.Effect<DateTime.TimeZone.Named, ToolFailed> =>
  namedTimeZone(name).pipe(
    Option.match({
      onNone: () =>
        Effect.fail(new ToolFailed({ message: invalidTimeZoneMessage(name) })),
      onSome: Effect.succeed,
    })
  );

const changeTimeZone = Effect.fnUntraced(function* changeTimeZone(
  {
    preferences,
    schedules,
    journal,
    defaultQuietHours,
    undos,
    eventId,
  }: BriefMovingServices,
  zone: DateTime.TimeZone.Named,
  toolCallId: string
) {
  const earlier = yield* preferences.readRaw("time_zone");
  const result = yield* preferences.setTimeZone(
    DateTime.zoneToString(zone),
    eventId
  );
  const movedSchedules = yield* schedules.moveRepeatingToTimeZone(
    zone,
    eventId
  );
  const { quietHours } = yield* preferences.quietHours(defaultQuietHours);
  yield* ensureBrief(
    { schedules, journal },
    { timeZone: zone, localTime: quietHours.end, eventId }
  );
  const after = yield* preferences.readRaw("time_zone");
  const changed = result.changed || movedSchedules.length > 0;
  if (changed && Option.isSome(after)) {
    yield* undos
      .record({
        eventId,
        toolCallId,
        inverse: {
          _tag: "RestoreTimeZone",
          ...(Option.isSome(earlier)
            ? {
                earlier: {
                  value: earlier.value.value,
                  source: earlier.value.source,
                },
              }
            : {}),
          after: {
            value: after.value.value,
            changedAt: after.value.changedAt,
          },
          timeZone: result.timeZone,
          movedSchedules,
        },
      })
      .pipe(Effect.orDie);
  }
  return { ...result, changed };
});

export const timeZoneSetting = (
  services: BriefMovingServices,
  { timeZone }: { readonly timeZone: string }
): Setting => ({
  reads: false,
  undoable: true,
  decidingValues: Effect.succeed(textArgument("timeZone", timeZone)),
  target: requestedTimeZone(timeZone).pipe(
    Effect.map((zone): SettingTarget => {
      const name = DateTime.zoneToString(zone);
      return {
        label: sameTarget(
          `change to the time zone, ${name}`,
          spokenChange("set", `your time zone to ${name}`, [
            name,
            name.split("/").at(-1)?.replaceAll("_", " ") ?? name,
          ])
        ),
        approvalSummary: `Set the time zone to ${name}`,
        work: ({ toolCallId }) =>
          changeTimeZone(services, zone, toolCallId).pipe(
            failingWith(failureMessageOf)
          ),
      };
    })
  ),
});
