import { plainWordsOf } from "../browser/plain-words.ts";
import { shapeOf } from "../browser/settled-text.ts";
import { isOnlyDayWord, namesDayInWords } from "./day-words.ts";
import type { FormFact } from "./prepared-form.ts";
import type { SavedStep } from "./saved-path.ts";

export interface PathChoice {
  readonly about: string;
  readonly choice: string;
  readonly shown: string;
  readonly isClear: boolean;
}

const numberToken = /\d+(?::\d+)?/gu;

const numbersIn = (text: string): readonly string[] =>
  text.match(numberToken) ?? [];

const isBareNumber = (text: string) => /^\s*\d+\s*$/u.test(text);

const valueOfField = (label: string, choice: string): PathChoice => ({
  about: label,
  choice,
  shown: label.trim() === "" ? choice : `${label.trim()}: ${choice}`,
  isClear: label.trim() !== "" || !isBareNumber(choice),
});

const subjectOfClick = (name: string) => {
  if (isOnlyDayWord(name)) {
    return "day";
  }
  return numbersIn(name).length === 0 ? plainWordsOf(name) : shapeOf(name);
};

const choiceOf = (step: SavedStep): PathChoice | undefined => {
  switch (step._tag) {
    case "Click": {
      const { kind, name } = step.element;
      return kind === "checkbox" ||
        (numbersIn(name).length === 0 && !namesDayInWords(name))
        ? undefined
        : {
            about: subjectOfClick(name),
            choice: name,
            shown: step.month === undefined ? name : `${name} ${step.month}`,
            isClear: step.month !== undefined || !isBareNumber(name),
          };
    }
    case "Type": {
      return numbersIn(step.text).length === 0
        ? undefined
        : valueOfField(step.element.name, step.text);
    }
    case "Choose": {
      return valueOfField(step.element.name, step.option);
    }
    case "Open":
    case "Scroll":
    case "Back": {
      return undefined;
    }
    default: {
      return step satisfies never;
    }
  }
};

const stepsThatCount = (path: readonly SavedStep[]) => {
  const steps: SavedStep[] = [];
  for (const step of path) {
    if (step._tag === "Open") {
      steps.length = 0;
    } else if (step._tag === "Back") {
      steps.pop();
    } else if (step._tag !== "Scroll") {
      steps.push(step);
    }
  }
  return steps;
};

export const choicesOf = (
  path: readonly SavedStep[]
): readonly PathChoice[] => {
  const newest = new Map<string, PathChoice>();
  for (const step of stepsThatCount(path)) {
    const found = choiceOf(step);
    if (found !== undefined) {
      newest.delete(found.about);
      newest.set(found.about, found);
    }
  }
  return [...newest.values()];
};

const kindsOfChoice: ReadonlySet<FormFact["kind"]> = new Set([
  "what",
  "date",
  "time",
  "people",
  "other",
]);

export const choicesToCheck = (
  path: readonly SavedStep[],
  facts: readonly FormFact[]
) => {
  const quotes = facts
    .filter(({ kind }) => kindsOfChoice.has(kind))
    .map(({ quote }) => quote);
  const numbersOfFacts = new Set(quotes.flatMap(numbersIn));
  const wordsOfFacts = plainWordsOf(quotes.join("\n"));
  return choicesOf(path).filter(({ choice }) => {
    const numbers = numbersIn(choice);
    return numbers.length === 0
      ? !wordsOfFacts.includes(plainWordsOf(choice))
      : !numbers.every((number) => numbersOfFacts.has(number));
  });
};
