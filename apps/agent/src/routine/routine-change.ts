import { Option, Result, Schema } from "effect";

import { LocalClockTimeSchema } from "../time/recurrence-rule.ts";
import {
  checkInRhythmText,
  rhythmOfInput,
  RhythmInputSchema,
} from "./check-in-rhythm.ts";
import {
  maxRoutineNameCharacters,
  nudgeAfterMisses,
} from "./routine-manifest.ts";
import type { CheckInSettings } from "./routine-manifest.ts";
import {
  fieldDescriptionOf,
  fieldLabelOf,
  fieldTypes,
  fieldUnitOf,
  maxChoiceOptions,
  maxFieldLabelCharacters,
  unitProblemOf,
} from "./tracker-fields.ts";
import type { TrackerField } from "./tracker-fields.ts";

export const RoutineNameSchema = Schema.Trim.pipe(
  Schema.check(
    Schema.isMinLength(1),
    Schema.isMaxLength(maxRoutineNameCharacters)
  )
);

export const FieldKeySchema = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^[a-z][a-z0-9_]{0,29}$/u))
);

const FieldLabelSchema = Schema.Trim.pipe(
  Schema.check(
    Schema.isMinLength(1),
    Schema.isMaxLength(maxFieldLabelCharacters)
  )
);

const addedFieldTypes = fieldTypes.filter((type) => type !== "done");

export const NewFieldSchema = Schema.Struct({
  key: FieldKeySchema,
  type: Schema.Literals(addedFieldTypes),
  unit: Schema.optionalKey(Schema.String),
  options: Schema.optionalKey(
    Schema.Array(FieldLabelSchema).pipe(
      Schema.check(Schema.isMinLength(1), Schema.isMaxLength(maxChoiceOptions))
    )
  ),
});

export type NewField = typeof NewFieldSchema.Type;

const FieldRenameSchema = Schema.Struct({
  key: Schema.String,
  label: FieldLabelSchema,
});

const UnitChangeSchema = Schema.Struct({
  key: Schema.String,
  unit: Schema.String,
});

export const RoutineChangeSchema = Schema.Struct({
  name: Schema.optionalKey(RoutineNameSchema),
  checkInTime: Schema.optionalKey(LocalClockTimeSchema),
  rhythm: Schema.optionalKey(RhythmInputSchema),
  onlyIfNotLogged: Schema.optionalKey(Schema.Boolean),
  nudge: Schema.optionalKey(Schema.Boolean),
  addFields: Schema.optionalKey(Schema.Array(NewFieldSchema)),
  renameFields: Schema.optionalKey(Schema.Array(FieldRenameSchema)),
  units: Schema.optionalKey(Schema.Array(UnitChangeSchema)),
});

export type RoutineChange = typeof RoutineChangeSchema.Type;

export const changesTrackerFields = (change: RoutineChange) =>
  (change.addFields?.length ?? 0) +
    (change.renameFields?.length ?? 0) +
    (change.units?.length ?? 0) >
  0;

export const changesCheckIn = (change: RoutineChange) =>
  change.checkInTime !== undefined ||
  change.rhythm !== undefined ||
  change.onlyIfNotLogged !== undefined ||
  change.nudge !== undefined;

export const changesAnything = (change: RoutineChange) =>
  change.name !== undefined ||
  changesCheckIn(change) ||
  changesTrackerFields(change);

export const changedCheckInOf = (
  before: CheckInSettings,
  change: RoutineChange,
  today: string
): CheckInSettings => ({
  scheduleId: before.scheduleId,
  time: change.checkInTime ?? before.time,
  rhythm:
    change.rhythm === undefined
      ? before.rhythm
      : rhythmOfInput(change.rhythm, today),
  onlyIfNotLogged: change.onlyIfNotLogged ?? before.onlyIfNotLogged,
  nudge: change.nudge ?? before.nudge,
});

const newFieldProblemOf = (
  field: NewField,
  keys: ReadonlySet<string>
): Option.Option<string> => {
  if (keys.has(field.key)) {
    return Option.some(`${field.key} is already a field`);
  }
  if (field.type === "number" && field.unit === undefined) {
    return Option.some(`${field.key} needs a unit`);
  }
  if (field.type === "choice" && field.options === undefined) {
    return Option.some(`${field.key} needs options`);
  }
  return field.type === "duration" && field.unit !== undefined
    ? unitProblemOf({ key: field.key, type: "duration" }, field.unit)
    : Option.none();
};

const trackerFieldOf = (field: NewField, optional: boolean): TrackerField => ({
  key: field.key,
  type: field.type,
  ...(field.unit === undefined ? {} : { unit: field.unit }),
  ...(field.options === undefined ? {} : { options: field.options }),
  ...(optional ? { optional: true } : {}),
});

export const fieldsWithNew = (
  fields: readonly TrackerField[],
  added: readonly NewField[],
  optional: boolean
): Result.Result<readonly TrackerField[], readonly string[]> => {
  const keys = new Set(fields.map(({ key }) => key));
  const problems: string[] = [];
  const next = [...fields];
  for (const field of added) {
    const problem = newFieldProblemOf(field, keys);
    if (Option.isSome(problem)) {
      problems.push(problem.value);
    } else {
      keys.add(field.key);
      next.push(trackerFieldOf(field, optional));
    }
  }
  return problems.length > 0 ? Result.fail(problems) : Result.succeed(next);
};

const renamed = (
  fields: readonly TrackerField[],
  { key, label }: typeof FieldRenameSchema.Type
): Result.Result<readonly TrackerField[], string> =>
  fields.some((field) => field.key === key)
    ? Result.succeed(
        fields.map((field) => (field.key === key ? { ...field, label } : field))
      )
    : Result.fail(`${key} is not a field`);

const withUnit = (
  fields: readonly TrackerField[],
  { key, unit }: typeof UnitChangeSchema.Type
): Result.Result<readonly TrackerField[], string> => {
  const field = fields.find((candidate) => candidate.key === key);
  if (field === undefined) {
    return Result.fail(`${key} is not a field`);
  }
  return Option.match(unitProblemOf(field, unit), {
    onSome: Result.fail,
    onNone: () =>
      Result.succeed(
        fields.map((candidate) =>
          candidate.key === key ? { ...candidate, unit } : candidate
        )
      ),
  });
};

export const changedFieldsOf = (
  fields: readonly TrackerField[],
  change: RoutineChange
): Result.Result<readonly TrackerField[], readonly string[]> => {
  const added = fieldsWithNew(fields, change.addFields ?? [], true);
  if (Result.isFailure(added)) {
    return added;
  }
  let next = added.success;
  const problems: string[] = [];
  const steps = [
    ...(change.renameFields ?? []).map((rename) => () => renamed(next, rename)),
    ...(change.units ?? []).map((unit) => () => withUnit(next, unit)),
  ];
  for (const step of steps) {
    const result = step();
    if (Result.isFailure(result)) {
      problems.push(result.failure);
    } else {
      next = result.success;
    }
  }
  return problems.length > 0 ? Result.fail(problems) : Result.succeed(next);
};

type CheckInShape = Omit<CheckInSettings, "scheduleId">;

interface ChangedRoutine {
  readonly name: string;
  readonly checkIn: CheckInShape;
  readonly fields: readonly TrackerField[];
}

const onOff = (value: boolean) => (value ? "on" : "off");

export const checkInConditionsText = ({
  onlyIfNotLogged,
  nudge,
}: Pick<CheckInShape, "onlyIfNotLogged" | "nudge">) =>
  [
    ...(onlyIfNotLogged ? ["only if not logged that day"] : []),
    ...(nudge
      ? [`a gentle nudge after ${nudgeAfterMisses} missed check-ins`]
      : []),
  ].join(", ");

const checkInChangeLinesOf = (before: CheckInShape, after: CheckInShape) => [
  ...(checkInRhythmText(before.rhythm, before.time) ===
  checkInRhythmText(after.rhythm, after.time)
    ? []
    : [
        `~ check-in: ${checkInRhythmText(before.rhythm, before.time)} to ${checkInRhythmText(after.rhythm, after.time)}`,
      ]),
  ...(before.onlyIfNotLogged === after.onlyIfNotLogged
    ? []
    : [`~ only if not logged that day: ${onOff(after.onlyIfNotLogged)}`]),
  ...(before.nudge === after.nudge
    ? []
    : [
        `~ nudge after ${nudgeAfterMisses} missed check-ins: ${onOff(after.nudge)}`,
      ]),
];

const fieldChangeLinesOf = (
  before: readonly TrackerField[],
  after: readonly TrackerField[]
) =>
  after.flatMap((field) => {
    const earlier = before.find(({ key }) => key === field.key);
    if (earlier === undefined) {
      return [`+ field ${fieldDescriptionOf(field)}`];
    }
    return [
      ...(fieldLabelOf(earlier) === fieldLabelOf(field)
        ? []
        : [
            `~ field ${field.key}: "${fieldLabelOf(earlier)}" to "${fieldLabelOf(field)}"`,
          ]),
      ...(fieldUnitOf(earlier) === fieldUnitOf(field)
        ? []
        : [
            `~ ${field.key} unit: ${fieldUnitOf(earlier) ?? "none"} to ${fieldUnitOf(field) ?? "none"}; old entries convert when read`,
          ]),
    ];
  });

export const changeLinesOf = (
  before: ChangedRoutine,
  after: ChangedRoutine
) => [
  ...(before.name === after.name
    ? []
    : [`~ name: "${before.name}" to "${after.name}"`]),
  ...checkInChangeLinesOf(before.checkIn, after.checkIn),
  ...fieldChangeLinesOf(before.fields, after.fields),
];
