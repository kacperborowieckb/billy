import type { DecidingValue } from "../approval/value-source.ts";
import type { NewField, Pin, RoutineChange } from "./routine-change.ts";
import type { RoutineTarget } from "./routine-target.ts";
import { fieldsOfRoutine } from "./routine-tracker.ts";
import { doneFieldKey, textFieldTypes } from "./tracker-fields.ts";
import type { TrackerField } from "./tracker-fields.ts";
import { knownUnits } from "./units.ts";

const keyAsWords = (key: string) => key.replaceAll("_", " ");

const isKnownUnit = (unit: string) =>
  knownUnits.includes(unit.trim().toLowerCase());

const customUnitsOf = (unit: string | undefined) =>
  unit === undefined || unit.trim() === "" || isKnownUnit(unit) ? [] : [unit];

interface WrittenLabel {
  readonly forms: readonly string[];
}

const labelOf = (text: string): WrittenLabel => ({ forms: [text] });

const keyLabelOf = (key: string): WrittenLabel => ({
  forms: [key, keyAsWords(key)],
});

const labelsOfField = ({ key, unit, options }: NewField) => [
  keyLabelOf(key),
  ...(options ?? []).map(labelOf),
  ...customUnitsOf(unit).map(labelOf),
];

const holdsText = (fields: readonly TrackerField[], key: string) =>
  fields.some((field) => field.key === key && textFieldTypes.has(field.type));

const dayMeaningLabelsOf = (dayMeaning: string | null | undefined) =>
  typeof dayMeaning === "string" ? [labelOf(dayMeaning)] : [];

const labelsOfPin = (
  { name, query: { where = [], derived = [] } }: Pin,
  fields: readonly TrackerField[]
) => [
  labelOf(name),
  ...where.flatMap(({ field, value }) =>
    typeof value === "string" && holdsText(fields, field)
      ? [labelOf(value)]
      : []
  ),
  ...derived.map(({ key }) => keyLabelOf(key)),
];

const labelsOfChange = (
  { name, addFields, renameFields, units, dayMeaning, pin }: RoutineChange,
  fields: readonly TrackerField[]
) => [
  ...(name === undefined ? [] : [labelOf(name)]),
  ...dayMeaningLabelsOf(dayMeaning),
  ...(addFields ?? []).flatMap(labelsOfField),
  ...(renameFields ?? []).map(({ label }) => labelOf(label)),
  ...(units ?? []).flatMap(({ unit }) => customUnitsOf(unit).map(labelOf)),
  ...(pin ?? []).flatMap((pinned) => labelsOfPin(pinned, fields)),
];

const writtenLabelsOf = (target: RoutineTarget): readonly WrittenLabel[] => {
  switch (target.op) {
    case "set_up": {
      return [
        labelOf(target.name),
        ...target.writtenFields.flatMap(labelsOfField),
        ...dayMeaningLabelsOf(target.dayMeaning),
      ];
    }
    case "change": {
      return labelsOfChange(target.change, target.fields);
    }
    default: {
      return [];
    }
  }
};

export const replacesEveryWrittenLabel = (
  target: Extract<RoutineTarget, { readonly op: "change" }>
) =>
  target.change.name !== undefined &&
  (target.change.addFields ?? []).length === 0 &&
  fieldsOfRoutine(target.routine).every(
    ({ key, label }) => key === doneFieldKey && label === undefined
  ) &&
  target.change.dayMeaning === undefined &&
  target.pinnedMetrics === undefined &&
  target.routine.trackers.every(({ dayMeaning }) => dayMeaning === undefined);

export const writtenLabelValuesOf = (
  target: RoutineTarget
): readonly DecidingValue[] =>
  writtenLabelsOf(target).map(({ forms }) => ({ _tag: "Text", forms }));
