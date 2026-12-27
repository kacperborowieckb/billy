import { Schema } from "effect";

import { elementKinds } from "../browser/browser-look.ts";
import type { BrowserElement, BrowserLook } from "../browser/browser-look.ts";
import type { BrowserStep } from "../browser/browser-step.ts";
import { isBareDay, monthShownIn } from "./month-shown.ts";

const SavedElementSchema = Schema.Struct({
  kind: Schema.Literals(elementKinds),
  name: Schema.String,
  occurrence: Schema.Int,
});

export type SavedElement = typeof SavedElementSchema.Type;

const SavedStepSchema = Schema.Union([
  Schema.TaggedStruct("Open", { url: Schema.String }),
  Schema.TaggedStruct("Click", {
    element: SavedElementSchema,
    stopsSending: Schema.optionalKey(Schema.Literal(true)),
    month: Schema.optionalKey(Schema.String),
  }),
  Schema.TaggedStruct("Type", {
    element: SavedElementSchema,
    text: Schema.String,
  }),
  Schema.TaggedStruct("Choose", {
    element: SavedElementSchema,
    option: Schema.String,
  }),
  Schema.TaggedStruct("Scroll", {
    direction: Schema.Literals(["down", "up"]),
  }),
  Schema.TaggedStruct("Back", {}),
]);

export type SavedStep = typeof SavedStepSchema.Type;

export const SavedPathSchema = Schema.Array(SavedStepSchema);

export { SavedElementSchema };

const isLike =
  ({ kind, name }: Pick<BrowserElement, "kind" | "name">) =>
  (other: BrowserElement) =>
    other.kind === kind && other.name === name;

export const savedElementOf = (
  elements: readonly BrowserElement[],
  number: number
): SavedElement | undefined => {
  const element = elements.find((candidate) => candidate.number === number);
  if (element === undefined) {
    return undefined;
  }
  const { kind, name } = element;
  return {
    kind,
    name,
    occurrence: elements.filter(isLike(element)).indexOf(element),
  };
};

export const numberOfSaved = (
  { kind, name, occurrence }: SavedElement,
  elements: readonly BrowserElement[]
) => elements.filter(isLike({ kind, name }))[occurrence]?.number;

export const isSameSavedElement = (
  one: SavedElement | undefined,
  other: SavedElement | undefined
) =>
  one !== undefined &&
  one.kind === other?.kind &&
  one.name === other.name &&
  one.occurrence === other.occurrence;

export const isLastClick = (
  path: readonly SavedStep[],
  element: SavedElement
) => {
  const last = path.findLast(({ _tag }) => _tag !== "Scroll");
  return last?._tag === "Click" && isSameSavedElement(last.element, element);
};

const monthOfDay = ({ name }: SavedElement, text: string) => {
  const month = isBareDay(name) ? monthShownIn(text) : undefined;
  return month === undefined ? {} : { month };
};

export const savedStepOf = (
  step: BrowserStep,
  { elements, text }: Pick<BrowserLook, "elements" | "text">
): SavedStep | undefined => {
  switch (step._tag) {
    case "Open":
    case "Scroll":
    case "Back": {
      return step;
    }
    case "Click": {
      const element = savedElementOf(elements, step.element);
      return element === undefined
        ? undefined
        : { ...step, element, ...monthOfDay(element, text) };
    }
    case "Type":
    case "Choose": {
      const element = savedElementOf(elements, step.element);
      return element === undefined ? undefined : { ...step, element };
    }
    default: {
      return step satisfies never;
    }
  }
};
