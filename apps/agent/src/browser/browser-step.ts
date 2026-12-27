import { Schema } from "effect";

import { PageUrl } from "../page-read/page-url.ts";

const element = Schema.Int;

export const BrowserStepSchema = Schema.Union([
  Schema.TaggedStruct("Open", { url: PageUrl }),
  Schema.TaggedStruct("Click", {
    element,
    stopsSending: Schema.optionalKey(Schema.Literal(true)),
  }),
  Schema.TaggedStruct("Type", { element, text: Schema.String }),
  Schema.TaggedStruct("Choose", { element, option: Schema.String }),
  Schema.TaggedStruct("Scroll", {
    direction: Schema.Literals(["down", "up"]),
  }),
  Schema.TaggedStruct("Back", {}),
]);

export type BrowserStep = typeof BrowserStepSchema.Type;

const controlCharacters = /\p{Cc}+/gu;

export const textWithoutControlKeys = (text: string) =>
  text.replaceAll(controlCharacters, " ");
