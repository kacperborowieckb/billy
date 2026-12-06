import { Option, Result, Schema } from "effect";

import { LocalClockTimeSchema } from "../time/recurrence-rule.ts";
import { maxRoutineNameCharacters } from "./routine-manifest.ts";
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

const FieldKeySchema = Schema.String.pipe(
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

export const FieldRenameSchema = Schema.Struct({
  key: Schema.String,
  label: FieldLabelSchema,
});

export const UnitChangeSchema = Schema.Struct({
  key: Schema.String,
  unit: Schema.String,
});

export const RoutineChangeSchema = Schema.Struct({
  name: Schema.optionalKey(RoutineNameSchema),
  checkInTime: Schema.optionalKey(LocalClockTimeSchema),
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

export const changesAnything = (change: RoutineChange) =>
  change.name !== undefined ||
  change.checkInTime !== undefined ||
  changesTrackerFields(change);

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

interface ChangedRoutine {
  readonly name: string;
  readonly checkInTime: string;
  readonly fields: readonly TrackerField[];
}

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
  ...(before.checkInTime === after.checkInTime
    ? []
    : [`~ check-in: daily ${before.checkInTime} to ${after.checkInTime}`]),
  ...fieldChangeLinesOf(before.fields, after.fields),
];
