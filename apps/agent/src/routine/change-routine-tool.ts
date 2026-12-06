import { Effect, Option, Schema } from "effect";

import { quoted } from "../approval/approval-summary.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import { setTimeZoneToolName } from "../preferences/set-time-zone-tool.ts";
import { quotedInLine } from "../receipt/quoted-in-line.ts";
import { changeResultOfRun, changing } from "../receipt/tool-change.ts";
import type { ChangeResult, SavedItem } from "../receipt/tool-change.ts";
import { LocalClockTimeSchema } from "../time/recurrence-rule.ts";
import { changeRoutineToolName } from "./change-routine-tool-name.ts";
import { maxRoutineNameCharacters } from "./routine-manifest.ts";
import type { RoutineToolServices } from "./routine-tool-services.ts";

export { changeRoutineToolName };

export const routineNotSetUpMessage =
  "The Routine was not set up. Tell the Owner that you could not set it up.";

export const noTimeZoneForRoutineMessage = `The time zone of the Owner is not known, so no Routine was set up. Ask the Owner where they live or for their time zone, call ${setTimeZoneToolName}, and then set up the Routine.`;

const routineOps = ["set_up"] as const;

const ChangeRoutineInput = Schema.Struct({
  op: Schema.Literals(routineOps).annotate({
    description:
      "set_up: make a new Routine with one yes or no Tracker and a daily check-in.",
  }),
  values: Schema.Record(Schema.String, Schema.Json).annotate({
    description: `The values of the op. set_up: {"name": the habit in a few words, at most ${maxRoutineNameCharacters} characters, "checkInTime": the local time of the daily check-in as HH:mm}.`,
  }),
});

type ChangeRoutineCall = typeof ChangeRoutineInput.Type;

const SetUpValues = Schema.Struct({
  name: Schema.Trim.pipe(
    Schema.check(
      Schema.isMinLength(1),
      Schema.isMaxLength(maxRoutineNameCharacters)
    )
  ),
  checkInTime: LocalClockTimeSchema,
});

const decodeSetUpValues = Schema.decodeUnknownOption(SetUpValues);

export const setUpValuesMessage = `The values do not fit set_up, so no Routine was set up. Give {"name": a short name of at most ${maxRoutineNameCharacters} characters, "checkInTime": "HH:mm"} and call ${changeRoutineToolName} again.`;

const SetUpOutput = Schema.Struct({
  routineId: Schema.String,
  name: Schema.String,
  checkInTime: Schema.String,
  alreadySet: Schema.Boolean,
});

const decodeSetUpOutput = Schema.decodeUnknownOption(SetUpOutput);

const newSetUpOf = (output: unknown) =>
  Option.filter(decodeSetUpOutput(output), ({ alreadySet }) => !alreadySet);

const savedItemsOf = (output: unknown): readonly SavedItem[] =>
  Option.match(newSetUpOf(output), {
    onNone: () => [],
    onSome: ({ routineId, name, checkInTime }) => [
      {
        ownerLine: `Routine set: ${quotedInLine(name)}, check-in daily ${checkInTime}`,
        savedAs: `Routine ${routineId}`,
      },
    ],
  });

const changeResultOf = (output: unknown): ChangeResult =>
  Option.isSome(newSetUpOf(output))
    ? "listed_as_saved"
    : changeResultOfRun(output);

const resolveCall =
  ({ ownerTimeZone }: RoutineToolServices) =>
  ({ values }: ChangeRoutineCall) =>
    Effect.gen(function* resolveCallEffect() {
      const setUp = decodeSetUpValues(values);
      if (Option.isNone(setUp)) {
        return yield* new ToolFailed({ message: setUpValuesMessage });
      }
      const timeZone = yield* ownerTimeZone;
      if (Option.isNone(timeZone)) {
        return yield* new ToolFailed({ message: noTimeZoneForRoutineMessage });
      }
      return { ...setUp.value, timeZone: timeZone.value };
    });

export const changeRoutineTool = (
  services: RoutineToolServices,
  eventId: string
) => {
  const { routines, undos, progress, redactor } = services;
  return recordedTool(
    { eventId, progress, redactor },
    {
      name: changeRoutineToolName,
      riskClass: "change",
      change: changing("new Routine"),
      resolve: resolveCall(services),
      approvalSummary: ({ name, checkInTime }) =>
        `Set up the Routine ${quoted(name)} with a daily check-in at ${checkInTime}`,
      undoable: () => true,
      changesRoutine: () => true,
      createsNew: true,
      savedItemsOf,
      changeResultOf,
      description:
        'Set up a Routine for repeated personal work, such as a daily habit. Use it when the Owner asks for help with a habit in their own words, for example "help me read 20 minutes a day". Guess a good check-in time when the Owner gives none, usually 21:00, and ask nothing more. Code makes a yes or no Tracker and a daily check-in that code sends with Done and Skip buttons, with no message of yours. Code adds a Receipt line under your message, so do not repeat it; the Owner can undo it in words. Say what you set up only after it succeeded.',
      inputSchema: ChangeRoutineInput,
      failureMessage: routineNotSetUpMessage,
      work: Effect.fnUntraced(function* setUpRoutineEffect(
        { name, checkInTime, timeZone },
        { toolCallId, ownerApproval }
      ) {
        const { routine, alreadySet } = yield* routines.setUp({
          name,
          checkInTime,
          timeZone,
          trustLevel: ownerApproval?.questionTurn.trustLevel ?? "owner",
          sourceEventId: eventId,
        });
        if (!alreadySet) {
          yield* undos
            .record({
              eventId,
              toolCallId,
              inverse: {
                _tag: "DeleteRoutine",
                routineId: routine.routineId,
                changedAt: routine.changedAt,
              },
            })
            .pipe(Effect.orDie);
        }
        return {
          routineId: routine.routineId,
          name: routine.name,
          checkInTime: routine.checkIn.time,
          alreadySet,
        };
      }),
    }
  );
};
