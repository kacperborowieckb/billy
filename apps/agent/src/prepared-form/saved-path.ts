import { Schema } from "effect";

import { elementKinds } from "../browser/browser-look.ts";
import type { BrowserElement } from "../browser/browser-look.ts";
import type { BrowserStep } from "../browser/browser-step.ts";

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

export const lastClickedIn = (path: readonly SavedStep[]) =>
  path.findLast((step) => step._tag === "Click")?.element;

export const isSameSavedElement = (
  one: SavedElement | undefined,
  other: SavedElement | undefined
) =>
  one !== undefined &&
  one.kind === other?.kind &&
  one.name === other.name &&
  one.occurrence === other.occurrence;

export const savedStepOf = (
  step: BrowserStep,
  elements: readonly BrowserElement[]
): SavedStep | undefined => {
  switch (step._tag) {
    case "Open":
    case "Scroll":
    case "Back": {
      return step;
    }
    case "Click":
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
