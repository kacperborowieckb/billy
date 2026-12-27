import { Schema } from "effect";

import { personalDataKinds } from "./personal-data.ts";
import { tapReasons } from "./tap-reason.ts";

export const elementKinds = [
  "link",
  "button",
  "field",
  "checkbox",
  "radio",
  "select",
  "file_upload",
] as const;

export type ElementKind = (typeof elementKinds)[number];

export const elementStates = [
  "enabled",
  "disabled",
  "crossed_out",
  "selected",
] as const;

export type ElementState = (typeof elementStates)[number];

export const unusableMark = "~~";

const States = Schema.Array(Schema.Literals(elementStates));

const PersonalData = Schema.Literals(personalDataKinds);

const BrowserElementSchema = Schema.Struct({
  number: Schema.Int,
  kind: Schema.Literals(elementKinds),
  name: Schema.String,
  states: States,
  value: Schema.optionalKey(Schema.String),
  options: Schema.optionalKey(
    Schema.Array(Schema.Struct({ name: Schema.String, states: States }))
  ),
  asksFor: Schema.optionalKey(PersonalData),
  form: Schema.optionalKey(Schema.Int),
  isRequired: Schema.optionalKey(Schema.Literal(true)),
  tapReason: Schema.optionalKey(Schema.Literals(tapReasons)),
});

export type BrowserElement = typeof BrowserElementSchema.Type;

const PagePartSchema = Schema.Union([Schema.String, Schema.Int]);

export type PagePart = typeof PagePartSchema.Type;

export const BrowserLookSchema = Schema.Struct({
  url: Schema.String,
  title: Schema.String,
  status: Schema.optionalKey(Schema.Int),
  text: Schema.String,
  parts: Schema.Array(PagePartSchema).pipe(
    Schema.annotate({
      description:
        "The text in reading order, with the number of each element at the place where the element starts.",
    })
  ),
  settledText: Schema.String.pipe(
    Schema.annotate({
      description:
        "The text with the values of the fields and with no text of a control that only offers a choice. A fact that stands here is shown and chosen.",
    })
  ),
  asksHumanProof: Schema.optionalKey(Schema.Literal(true)),
  elements: Schema.Array(BrowserElementSchema),
  stoppedSends: Schema.optionalKey(
    Schema.Int.pipe(
      Schema.annotate({
        description:
          "The number of requests with data that code stopped since it stops them. Absent while the page can send.",
      })
    )
  ),
  screenshot: Schema.optionalKey(Schema.Uint8ArrayFromBase64),
});

export type BrowserLook = typeof BrowserLookSchema.Type;

export interface PagePicture {
  readonly url: string;
  readonly screenshot: Uint8Array;
}

export const elementStatesOf = ({
  disabled,
  crossedOut,
  selected,
}: {
  readonly disabled: boolean;
  readonly crossedOut: boolean;
  readonly selected: boolean;
}): readonly ElementState[] => {
  const marks: readonly ElementState[] = [
    ...(disabled ? (["disabled"] as const) : []),
    ...(crossedOut ? (["crossed_out"] as const) : []),
  ];
  return [
    ...(marks.length === 0 ? (["enabled"] as const) : marks),
    ...(selected ? (["selected"] as const) : []),
  ];
};

export const isUsable = (states: readonly ElementState[]) =>
  states.includes("enabled");

export const isEnabled = (states: readonly ElementState[]) =>
  !states.includes("disabled");
