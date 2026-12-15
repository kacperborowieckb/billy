import { Cause, DateTime, Effect, Option, Schema } from "effect";

import { textArgument } from "../approval/deciding-values.ts";
import type { Journal } from "../journal/journal.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type { TurnProgress } from "../personal-agent/turn-progress.ts";
import type { ChangeUndos } from "../receipt/change-undos.ts";
import { sameTarget } from "../receipt/target-label.ts";
import { changing } from "../receipt/tool-change.ts";
import { ensureBrief } from "../schedule/brief.ts";
import type { Schedules } from "../schedule/schedules.ts";
import type { QuietHours } from "../time/quiet-hours.ts";
import { namedTimeZone } from "../time/time-zone.ts";
import type { Redactor } from "../tracing/redactor.ts";
import { InvalidTimeZone } from "./invalid-time-zone.ts";
import type { OwnerPreferences } from "./owner-preferences.ts";

export const setTimeZoneToolName = "set_time_zone";

export const timeZoneNotChangedMessage =
  "The time zone was not changed. Tell the Owner that you could not change it.";

export interface PreferenceToolServices {
  readonly preferences: OwnerPreferences["Service"];
  readonly schedules: Schedules["Service"];
  readonly journal: Journal["Service"];
  readonly defaultQuietHours: QuietHours;
  readonly progress: TurnProgress["Service"];
  readonly redactor: Redactor["Service"];
}

export interface TimeZoneToolServices extends PreferenceToolServices {
  readonly undos: ChangeUndos["Service"];
}

const SetTimeZoneInput = Schema.Struct({
  timeZone: Schema.String.pipe(
    Schema.annotate({
      description:
        "The IANA time zone name of the Owner, for example Europe/Warsaw or America/New_York. Derive it from the place where the Owner lives or from the name that they give.",
    })
  ),
});

const invalidTimeZoneMessage = (name: string) =>
  `${JSON.stringify(name)} is not an IANA time zone name. The time zone was not changed. Tell the Owner that you could not set it, and ask for their city or an IANA name such as Europe/Warsaw.`;

const failureMessageOf = (cause: Cause.Cause<unknown>) => {
  const error = Cause.findErrorOption(cause);
  if (Option.isSome(error) && error.value instanceof InvalidTimeZone) {
    return invalidTimeZoneMessage(error.value.name);
  }
  return timeZoneNotChangedMessage;
};

const requestedTimeZone = (name: string) =>
  namedTimeZone(name).pipe(
    Option.match({
      onNone: () =>
        Effect.fail(new ToolFailed({ message: invalidTimeZoneMessage(name) })),
      onSome: Effect.succeed,
    })
  );

export const setTimeZoneTool = (
  {
    preferences,
    schedules,
    journal,
    defaultQuietHours,
    progress,
    redactor,
    undos,
  }: TimeZoneToolServices,
  eventId: string
) =>
  recordedTool(
    { eventId, progress, redactor },
    {
      name: setTimeZoneToolName,
      callClass: "Undoable",
      change: changing("change to the time zone"),
      undoable: () => true,
      fixTarget: { keyOf: () => "time_zone", isMiss: () => false },
      resolve: ({ timeZone }) => requestedTimeZone(timeZone),
      decidingValues: ({ timeZone }) =>
        Effect.succeed(textArgument("timeZone", timeZone)),
      targetLabel: (zone) =>
        sameTarget(`change to the time zone, ${DateTime.zoneToString(zone)}`),
      approvalSummary: (zone) =>
        `Set the time zone to ${DateTime.zoneToString(zone)}`,
      ability: {
        group: "Settings",
        hint: "Set the time zone of the Owner, so that Reminders come at the right local time.",
      },
      description:
        "Set the time zone of the Owner. It decides the local date and time that you see in every Turn, and the repeating Reminders keep their local time in the new time zone. Call it when the Owner says where they live or gives their time zone, also when they change it. Fails with a message when the name is not an IANA time zone name, and then nothing changes.",
      inputSchema: SetTimeZoneInput,
      failureMessage: failureMessageOf,
      work: Effect.fnUntraced(function* changeTimeZoneEffect(
        zone,
        { toolCallId }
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
      }),
    }
  );
