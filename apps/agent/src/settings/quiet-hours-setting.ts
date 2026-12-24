import { Effect, Option, Schema } from "effect";

import { textArgument } from "../approval/deciding-values.ts";
import { ToolFailed } from "../model-gateway/tool-failed.ts";
import { withPreferenceUndo } from "../receipt/preference-undo.ts";
import { clockNamesOf, spokenChange } from "../receipt/spoken-change.ts";
import { sameTarget } from "../receipt/target-label.ts";
import { moveBriefToNewQuietHoursEnd } from "../schedule/brief.ts";
import { QuietHoursSchema, quietHoursText } from "../time/quiet-hours.ts";
import type { QuietHours } from "../time/quiet-hours.ts";
import { LocalClockTimeSchema } from "../time/recurrence-rule.ts";
import { failingWith } from "./setting.ts";
import type { Setting, SettingTarget } from "./setting.ts";
import type { BriefMovingServices } from "./time-zone-setting.ts";

export const quietHoursNotChangedMessage =
  "The Quiet Hours were not changed. Tell the Owner that you could not change them.";

export const invalidQuietHoursMessage =
  "The Quiet Hours were not changed. Give both start and end as HH:mm, and make the start differ from the end.";

export const quietHoursFields = {
  start: Schema.optionalKey(
    LocalClockTimeSchema.pipe(
      Schema.annotate({
        description:
          "With op quiet_hours: the local time when Quiet Hours start, as HH:mm. Give it together with end to change them.",
      })
    )
  ),
  end: Schema.optionalKey(
    LocalClockTimeSchema.pipe(
      Schema.annotate({
        description:
          "With op quiet_hours: the local time when Quiet Hours end, as HH:mm. Give it together with start to change them.",
      })
    )
  ),
};

interface QuietHoursInput {
  readonly start?: string;
  readonly end?: string;
}

const failing = failingWith(() => quietHoursNotChangedMessage);

const readTargetOf = ({
  preferences,
  defaultQuietHours,
}: BriefMovingServices): SettingTarget => ({
  label: {},
  approvalSummary: "Show the Quiet Hours",
  work: () =>
    preferences.quietHours(defaultQuietHours).pipe(
      Effect.map(({ quietHours, source }) => ({
        ...quietHours,
        source,
        changed: false,
      })),
      failing
    ),
});

const changeQuietHours = Effect.fnUntraced(function* changeQuietHours(
  services: BriefMovingServices,
  requested: QuietHours,
  toolCallId: string
) {
  const { preferences, schedules, journal, defaultQuietHours, eventId } =
    services;
  const { quietHours, source, changed, briefMoved } = yield* withPreferenceUndo(
    services,
    { key: "quiet_hours", eventId, toolCallId },
    Effect.gen(function* changeWithBriefEffect() {
      const result = yield* preferences.setQuietHours(
        requested,
        defaultQuietHours,
        eventId
      );
      const moved = yield* moveBriefToNewQuietHoursEnd(
        { schedules, journal },
        {
          oldEnd: result.previous.end,
          newEnd: result.quietHours.end,
          eventId,
        }
      );
      return { ...result, briefMoved: moved };
    })
  );
  return { ...quietHours, source, changed, briefMoved };
});

const changeTargetOf = (
  services: BriefMovingServices,
  requested: QuietHours
): SettingTarget => ({
  label: sameTarget(
    `change to Quiet Hours, ${quietHoursText(requested)}`,
    spokenChange(
      "set",
      `your quiet hours to ${quietHoursText(requested)}`,
      clockNamesOf(quietHoursText(requested))
    )
  ),
  approvalSummary: `Set the Quiet Hours from ${requested.start} to ${requested.end}`,
  work: ({ toolCallId }) =>
    changeQuietHours(services, requested, toolCallId).pipe(failing),
});

const decodeQuietHours = Schema.decodeUnknownOption(QuietHoursSchema);

export const quietHoursSetting = (
  services: BriefMovingServices,
  { start, end }: QuietHoursInput
): Setting => {
  const reads = start === undefined && end === undefined;
  return {
    reads,
    undoable: start !== undefined && end !== undefined,
    decidingValues: Effect.succeed([
      ...textArgument("start", start),
      ...textArgument("end", end),
    ]),
    target: reads
      ? Effect.succeed(readTargetOf(services))
      : Option.match(decodeQuietHours({ start, end }), {
          onNone: () =>
            Effect.fail(new ToolFailed({ message: invalidQuietHoursMessage })),
          onSome: (requested) =>
            Effect.succeed(changeTargetOf(services, requested)),
        }),
  };
};
