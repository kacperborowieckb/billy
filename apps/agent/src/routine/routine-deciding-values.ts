import { Effect, Option, Schema } from "effect";

import {
  noDecidingValues,
  targetArguments,
  textArgument,
  valueArgument,
} from "../approval/deciding-values.ts";
import type {
  DecidingArguments,
  LabelledRecord,
} from "../approval/deciding-values.ts";
import { LocalClockTimeSchema } from "../time/recurrence-rule.ts";
import type { ChangeRoutineCall, RoutineOp } from "./change-routine-input.ts";
import { checkedValuesOf } from "./owner-words.ts";
import { routineRecordsOf } from "./routine-records.ts";
import type { RoutineTarget } from "./routine-target.ts";
import type { RoutineToolServices } from "./routine-tool-services.ts";
import { trackerOfRoutine } from "./routine-tracker.ts";
import type { TrackerField } from "./tracker-fields.ts";

const routineArguments = (
  routineIds: readonly string[],
  records: readonly LabelledRecord[]
) => targetArguments("values.routineId", routineIds, records);

const entryArguments = (
  argument: string,
  entries: readonly { readonly entryId: string }[]
) =>
  targetArguments(
    argument,
    entries.map(({ entryId }) => entryId),
    []
  );

const labelArguments = (
  argument: string,
  labelled: readonly { readonly label: string }[]
) => labelled.flatMap(({ label }) => textArgument(argument, label));

const keyArguments = (
  argument: string,
  keyed: readonly { readonly key: string }[]
) => keyed.flatMap(({ key }) => textArgument(argument, key));

const unitArguments = (
  argument: string,
  withUnits: readonly { readonly unit?: string | undefined }[]
) => withUnits.flatMap(({ unit }) => textArgument(argument, unit));

const checkInArguments = ({
  rhythm,
  onlyIfNotLogged,
  nudge,
}: {
  readonly rhythm?: unknown;
  readonly onlyIfNotLogged?: boolean | undefined;
  readonly nudge?: boolean | undefined;
}) => [
  ...valueArgument("values.rhythm", Schema.Unknown, rhythm),
  ...valueArgument("values.onlyIfNotLogged", Schema.Boolean, onlyIfNotLogged),
  ...valueArgument("values.nudge", Schema.Boolean, nudge),
];

const trackerArguments = Effect.fnUntraced(function* trackerArguments(
  { routines }: RoutineToolServices,
  routineId: string,
  raw: Readonly<Record<string, unknown>>
) {
  const routine = yield* routines.byId(routineId);
  const fields: readonly TrackerField[] = Option.match(
    Option.flatMap(routine, trackerOfRoutine),
    { onNone: () => [], onSome: (tracker) => tracker.fields }
  );
  return Option.match(checkedValuesOf(fields, raw), {
    onNone: () => valueArgument("values.values", Schema.Unknown, raw),
    onSome: (values): DecidingArguments => [
      {
        argument: "values.values",
        deciding: { _tag: "TrackerValues", fields, values },
      },
    ],
  });
});

export const trackerValuesOf = (
  services: RoutineToolServices,
  routineId: string,
  raw: Readonly<Record<string, unknown>>
) =>
  trackerArguments(services, routineId, raw).pipe(
    Effect.map((found) => found.map(({ deciding }) => deciding))
  );

const argumentsOfTarget = Effect.fnUntraced(function* argumentsOfTarget(
  services: RoutineToolServices,
  target: RoutineTarget
) {
  const records = yield* routineRecordsOf(services.routines);
  switch (target.op) {
    case "set_up": {
      return [
        ...textArgument("values.name", target.name),
        ...valueArgument(
          "values.checkInTime",
          LocalClockTimeSchema,
          target.checkIn.time
        ),
        ...checkInArguments(target.checkIn),
        ...keyArguments("values.fields.key", target.writtenFields),
        ...unitArguments("values.fields.unit", target.writtenFields),
      ];
    }
    case "log": {
      const logged = yield* Effect.forEach(
        target.entries,
        ({ routineId, values }) => trackerArguments(services, routineId, values)
      );
      return [
        ...routineArguments(
          target.entries.map(({ routineId }) => routineId),
          records
        ),
        ...logged.flat(),
      ];
    }
    case "correct": {
      return [
        ...entryArguments("values.entryId", [target.entry]),
        ...routineArguments([target.entry.routineId], records),
        ...(yield* trackerArguments(
          services,
          target.entry.routineId,
          target.values
        )),
      ];
    }
    case "delete_entry": {
      return [
        ...entryArguments("values.entryId", [target.entry]),
        ...routineArguments([target.entry.routineId], records),
      ];
    }
    case "confirm": {
      return [
        ...entryArguments("values.entryIds", target.entries),
        ...routineArguments(
          target.entries.map(({ routineId }) => routineId),
          records
        ),
      ];
    }
    case "change": {
      const {
        name,
        addFields = [],
        renameFields = [],
        units = [],
        pin = [],
        unpin = [],
      } = target.change;
      return [
        ...routineArguments([target.routine.routineId], records),
        ...textArgument("values.name", name),
        ...checkInArguments(target.change),
        ...keyArguments("values.addFields.key", addFields),
        ...unitArguments("values.addFields.unit", addFields),
        ...labelArguments("values.renameFields.label", renameFields),
        ...unitArguments("values.units.unit", units),
        ...pin.flatMap((pinned) =>
          textArgument("values.pin.name", pinned.name)
        ),
        ...unpin.flatMap((unpinned) => textArgument("values.unpin", unpinned)),
      ];
    }
    case "pause":
    case "resume": {
      return routineArguments([target.routine.routineId], records);
    }
    case "hold": {
      return [
        ...routineArguments([target.routine.routineId], records),
        ...valueArgument("values.until", Schema.String, target.until),
      ];
    }
    case "coaching": {
      return valueArgument("values.level", Schema.String, target.level);
    }
    default: {
      return target satisfies never;
    }
  }
});

export const routineDecidingValues =
  (
    services: RoutineToolServices,
    resolve: (
      input: ChangeRoutineCall
    ) => Effect.Effect<RoutineTarget, unknown>,
    turnHasOwnerWords: boolean
  ) =>
  (input: ChangeRoutineCall) =>
    input.op === "log" && !turnHasOwnerWords
      ? noDecidingValues()
      : resolve(input).pipe(
          Effect.flatMap((target) => argumentsOfTarget(services, target))
        );

const opsThatNeedOnlyTheOwnerMessage: ReadonlySet<RoutineOp> = new Set([
  "set_up",
  "change",
  "pause",
  "hold",
  "resume",
  "coaching",
]);

const correctedValuesOf =
  (services: RoutineToolServices) => (target: RoutineTarget) =>
    target.op === "correct"
      ? trackerArguments(services, target.entry.routineId, target.values)
      : Effect.die(new Error("A correction resolved to another op"));

export const routineValuesNeededOf =
  (
    services: RoutineToolServices,
    resolve: (input: ChangeRoutineCall) => Effect.Effect<RoutineTarget, unknown>
  ) =>
  (input: ChangeRoutineCall) => {
    if (opsThatNeedOnlyTheOwnerMessage.has(input.op)) {
      return noDecidingValues();
    }
    return input.op === "correct"
      ? resolve(input).pipe(Effect.flatMap(correctedValuesOf(services)))
      : undefined;
  };
