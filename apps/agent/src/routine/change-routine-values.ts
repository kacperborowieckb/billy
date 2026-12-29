import { Schema, SchemaAST } from "effect";

import { LocalClockTimeSchema } from "../time/recurrence-rule.ts";
import { RhythmInputSchema } from "./check-in-rhythm.ts";
import { CoachingValues } from "./coaching-call.ts";
import {
  DayMeaningSchema,
  NewFieldSchema,
  RoutineChangeSchema,
  RoutineNameSchema,
} from "./routine-change.ts";
import { PeriodSchema } from "./routine-period.ts";
import type { RoutineChangeOp } from "./routine-tool-names.ts";
import { presets, workoutWeightUnits } from "./workout-set.ts";

const ValuesSchema = Schema.Record(Schema.String, Schema.Json);

export const SetUpValues = Schema.Struct({
  name: RoutineNameSchema,
  checkInTime: LocalClockTimeSchema,
  preset: Schema.optionalKey(Schema.Literals(presets)),
  unit: Schema.optionalKey(Schema.Literals(workoutWeightUnits)),
  rhythm: Schema.optionalKey(RhythmInputSchema),
  onlyIfNotLogged: Schema.optionalKey(Schema.Boolean),
  nudge: Schema.optionalKey(Schema.Boolean),
  fields: Schema.optionalKey(Schema.Array(NewFieldSchema)),
  dayMeaning: Schema.optionalKey(DayMeaningSchema),
});

export const LogValues = Schema.Struct({
  entries: Schema.NonEmptyArray(
    Schema.Struct({
      routineId: Schema.String,
      values: ValuesSchema,
      period: Schema.optionalKey(PeriodSchema),
    })
  ),
});

export const CorrectValues = Schema.Struct({
  entryId: Schema.String,
  values: ValuesSchema,
});

export const EntryValues = Schema.Struct({ entryId: Schema.String });

export const ConfirmValues = Schema.Struct({
  entryIds: Schema.NonEmptyArray(Schema.String),
});

export const VersionedValues = Schema.Struct({
  routineId: Schema.String,
  version: Schema.Int,
});

export const ChangeValues = Schema.Struct({
  ...VersionedValues.fields,
  ...RoutineChangeSchema.fields,
});

export const HoldValues = Schema.Struct({
  ...VersionedValues.fields,
  until: PeriodSchema,
});

const valuesOfOps = {
  set_up: SetUpValues,
  log: LogValues,
  correct: CorrectValues,
  delete_entry: EntryValues,
  confirm: ConfirmValues,
  change: ChangeValues,
  pause: VersionedValues,
  hold: HoldValues,
  resume: VersionedValues,
  coaching: CoachingValues,
} as const satisfies Record<
  RoutineChangeOp,
  Schema.Struct<Schema.Struct.Fields>
>;

type RoutineField = {
  [Op in RoutineChangeOp]: keyof (typeof valuesOfOps)[Op]["fields"];
}[RoutineChangeOp];

const shownFields: Readonly<
  Partial<Record<RoutineField, Schema.Codec<Schema.Json>>>
> = {
  checkInTime: Schema.String,
  until: Schema.String,
  version: Schema.Finite,
  entryIds: Schema.Array(Schema.String),
  dayMeaning: Schema.NullOr(Schema.String),
  coachingLevel: Schema.NullOr(Schema.String),
  entries: Schema.Json,
  rhythm: Schema.Json,
  fields: Schema.Json,
  addFields: Schema.Json,
  renameFields: Schema.Json,
  units: Schema.Json,
  target: Schema.Json,
  pin: Schema.Json,
  mute: Schema.Json,
  unmute: Schema.Json,
};

export const changeRoutineInputOf = (op: RoutineChangeOp) =>
  Schema.StructWithRest(Schema.Struct({ op: Schema.Literal(op) }), [
    Schema.Record(Schema.String, Schema.Json),
  ]);

export type ChangeRoutineCall = ReturnType<typeof changeRoutineInputOf>["Type"];

const isShownField = (name: string): name is keyof typeof shownFields =>
  Object.hasOwn(shownFields, name);

const shownFieldOf = (name: string, field: Schema.Top) => {
  const shown = isShownField(name) ? shownFields[name] : undefined;
  if (shown === undefined) {
    return field;
  }
  return SchemaAST.isOptional(field.ast) ? Schema.optionalKey(shown) : shown;
};

export const shownRoutineInputOf = (op: RoutineChangeOp) =>
  Schema.Struct({
    op: Schema.Literal(op),
    ...Object.fromEntries(
      Object.entries(valuesOfOps[op].fields).map(([name, field]) => [
        name,
        shownFieldOf(name, field),
      ])
    ),
  });
