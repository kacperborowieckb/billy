import { plainWordsOf } from "../browser/plain-words.ts";
import { shapeOf } from "../browser/settled-text.ts";
import type { FormFact } from "./prepared-form.ts";
import type { SavedStep } from "./saved-path.ts";

interface PathChoice {
  readonly about: string;
  readonly choice: string;
}

const numberToken = /\d+(?::\d+)?/gu;

const numbersIn = (text: string): readonly string[] =>
  text.match(numberToken) ?? [];

const choiceOf = (step: SavedStep): PathChoice | undefined => {
  switch (step._tag) {
    case "Click": {
      const { kind, name } = step.element;
      return kind === "checkbox" || numbersIn(name).length === 0
        ? undefined
        : { about: shapeOf(name), choice: name };
    }
    case "Type": {
      return numbersIn(step.text).length === 0
        ? undefined
        : { about: step.element.name, choice: step.text };
    }
    case "Choose": {
      return { about: step.element.name, choice: step.option };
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

export const choicesOf = (path: readonly SavedStep[]): readonly string[] => {
  const newest = new Map<string, string>();
  for (const step of stepsThatCount(path)) {
    const found = choiceOf(step);
    if (found !== undefined) {
      newest.delete(found.about);
      newest.set(found.about, found.choice);
    }
  }
  return [...newest.values()];
};

export const choicesToCheck = (
  path: readonly SavedStep[],
  facts: readonly FormFact[]
) => {
  const numbersOfFacts = new Set(
    facts.flatMap(({ quote }) => numbersIn(quote))
  );
  const wordsOfFacts = plainWordsOf(facts.map(({ quote }) => quote).join("\n"));
  return choicesOf(path).filter((choice) => {
    const numbers = numbersIn(choice);
    return numbers.length === 0
      ? !wordsOfFacts.includes(plainWordsOf(choice))
      : !numbers.every((number) => numbersOfFacts.has(number));
  });
};
