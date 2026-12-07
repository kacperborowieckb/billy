import { textFoundInWords } from "./owner-words.ts";
import type { NewField, RoutineChange } from "./routine-change.ts";
import type { RoutineTarget } from "./routine-target.ts";
import { knownUnits } from "./units.ts";

const keyAsWords = (key: string) => key.replaceAll("_", " ");

const labelsOfField = ({ key, unit, options }: NewField) => [
  keyAsWords(key),
  ...(options ?? []),
  ...(unit === undefined || knownUnits.includes(unit.toLowerCase())
    ? []
    : [unit]),
];

const labelsOfChange = ({ name, addFields, renameFields }: RoutineChange) => [
  ...(name === undefined ? [] : [name]),
  ...(addFields ?? []).flatMap(labelsOfField),
  ...(renameFields ?? []).map(({ label }) => label),
];

const writtenLabelsOf = (target: RoutineTarget): readonly string[] => {
  switch (target.op) {
    case "set_up": {
      return [target.name, ...target.writtenFields.flatMap(labelsOfField)];
    }
    case "change": {
      return labelsOfChange(target.change);
    }
    default: {
      return [];
    }
  }
};

export const labelsFoundInWords = (target: RoutineTarget, words: string) =>
  writtenLabelsOf(target).every((label) => textFoundInWords(label, words));
