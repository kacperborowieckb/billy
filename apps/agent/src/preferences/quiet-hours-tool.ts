import { Effect, Option, Schema } from "effect";

import { textArgument } from "../approval/deciding-values.ts";
import type { Journal } from "../journal/journal.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type { TurnProgress } from "../personal-agent/turn-progress.ts";
import type { ChangeUndos } from "../receipt/change-undos.ts";
import { withPreferenceUndo } from "../receipt/preference-undo.ts";
import { sameTarget } from "../receipt/target-label.ts";
import { moveBriefToNewQuietHoursEnd } from "../schedule/brief.ts";
import type { Schedules } from "../schedule/schedules.ts";
import { QuietHoursSchema, quietHoursText } from "../time/quiet-hours.ts";
import type { QuietHours } from "../time/quiet-hours.ts";
import { LocalClockTimeSchema } from "../time/recurrence-rule.ts";
import type { Redactor } from "../tracing/redactor.ts";
import type { OwnerPreferences } from "./owner-preferences.ts";

export const quietHoursToolName = "quiet_hours";

export const quietHoursNotChangedMessage =
  "The Quiet Hours were not changed. Tell the Owner that you could not change them.";

export const invalidQuietHoursMessage =
  "The Quiet Hours were not changed. Give both start and end as HH:mm, and make the start differ from the end.";

export interface QuietHoursToolServices {
  readonly preferences: OwnerPreferences["Service"];
  readonly schedules: Schedules["Service"];
  readonly journal: Journal["Service"];
  readonly undos: ChangeUndos["Service"];
  readonly defaultQuietHours: QuietHours;
  readonly progress: TurnProgress["Service"];
  readonly redactor: Redactor["Service"];
}

const QuietHoursInput = Schema.Struct({
  start: Schema.optionalKey(
    LocalClockTimeSchema.pipe(
      Schema.annotate({
        description:
          "The local time when Quiet Hours start, as HH:mm. Give it together with end to change the Quiet Hours.",
      })
    )
  ),
  end: Schema.optionalKey(
    LocalClockTimeSchema.pipe(
      Schema.annotate({
        description:
          "The local time when Quiet Hours end, as HH:mm. Give it together with start to change the Quiet Hours.",
      })
    )
  ),
});

type QuietHoursRequest =
  | { readonly _tag: "Read" }
  | { readonly _tag: "Set"; readonly quietHours: QuietHours };

const requestedQuietHours = ({
  start,
  end,
}: typeof QuietHoursInput.Type): Effect.Effect<
  QuietHoursRequest,
  ToolFailed
> => {
  if (start === undefined && end === undefined) {
    return Effect.succeed({ _tag: "Read" });
  }
  const quietHours =
    start === undefined || end === undefined
      ? Option.none<QuietHours>()
      : Schema.decodeUnknownOption(QuietHoursSchema)({ start, end });
  return Option.isNone(quietHours)
    ? Effect.fail(new ToolFailed({ message: invalidQuietHoursMessage }))
    : Effect.succeed({ _tag: "Set", quietHours: quietHours.value });
};

export const quietHoursTool = (
  {
    preferences,
    schedules,
    journal,
    undos,
    defaultQuietHours,
    progress,
    redactor,
  }: QuietHoursToolServices,
  eventId: string
) =>
  recordedTool(
    { eventId, progress, redactor },
    {
      name: quietHoursToolName,
      callClass: "Read",
      decidingValues: ({ start, end }) =>
        Effect.succeed([
          ...textArgument("start", start),
          ...textArgument("end", end),
        ]),
      callClassOfInput: ({ start, end }) =>
        start === undefined && end === undefined ? "Read" : "Undoable",
      change: {
        words: "change to Quiet Hours",
        reads: ({ start, end }) => start === undefined && end === undefined,
      },
      undoable: ({ start, end }) => start !== undefined && end !== undefined,
      resolve: requestedQuietHours,
      targetLabel: (request) =>
        request._tag === "Read"
          ? {}
          : sameTarget(
              `change to Quiet Hours, ${quietHoursText(request.quietHours)}`
            ),
      approvalSummary: (request) =>
        request._tag === "Read"
          ? "Show the Quiet Hours"
          : `Set the Quiet Hours from ${request.quietHours.start} to ${request.quietHours.end}`,
      ability: {
        group: "Settings",
        hint: "Read or change the Quiet Hours, in which code holds every Proactive Message.",
      },
      description:
        "Read or change the Quiet Hours of the Owner: the local time when you send no Proactive Message. Call it with no input to read them. To change them, give both start and end as HH:mm in the local time of the Owner. For example, when the Owner says not to message them before 9, keep the start and give end 09:00. The start must differ from the end. Reminders and Scheduled Tasks that the Owner set still arrive in Quiet Hours. It returns the Quiet Hours, their source (owner or default), and whether they changed. A Brief that was at the old end moves to the new end.",
      inputSchema: QuietHoursInput,
      failureMessage: quietHoursNotChangedMessage,
      work: Effect.fnUntraced(function* quietHoursEffect(
        request,
        { toolCallId }
      ) {
        if (request._tag === "Read") {
          const current = yield* preferences.quietHours(defaultQuietHours);
          return {
            ...current.quietHours,
            source: current.source,
            changed: false,
          };
        }
        const result = yield* withPreferenceUndo(
          { preferences, undos },
          { key: "quiet_hours", eventId, toolCallId },
          Effect.gen(function* changeQuietHoursEffect() {
            const changed = yield* preferences.setQuietHours(
              request.quietHours,
              defaultQuietHours,
              eventId
            );
            const briefMoved = yield* moveBriefToNewQuietHoursEnd(
              { schedules, journal },
              {
                oldEnd: changed.previous.end,
                newEnd: changed.quietHours.end,
                eventId,
              }
            );
            return { ...changed, briefMoved };
          })
        );
        return {
          ...result.quietHours,
          source: result.source,
          changed: result.changed,
          briefMoved: result.briefMoved,
        };
      }),
    }
  );
