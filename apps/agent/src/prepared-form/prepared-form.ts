import { Schema } from "effect";

import { blockReasons } from "../browser-task/browser-task-result.ts";
import { commitReasons } from "../browser-task/step-class.ts";
import { contactDetailNames } from "../contact-details/contact-detail-names.ts";
import { DetailFieldSchema } from "./detail-fields.ts";
import { SavedElementSchema, SavedPathSchema } from "./saved-path.ts";

export const factKinds = [
  "what",
  "date",
  "time",
  "people",
  "place",
  "price",
  "cancellation",
  "other",
] as const;

export const FormFactSchema = Schema.Struct({
  kind: Schema.Literals(factKinds),
  quote: Schema.String,
});

export type FormFact = typeof FormFactSchema.Type;

export const PreparedFormSchema = Schema.Struct({
  url: Schema.String,
  host: Schema.String,
  facts: Schema.Array(FormFactSchema),
  options: Schema.Array(Schema.String),
  details: Schema.Array(Schema.Literals(contactDetailNames)),
  detailFields: Schema.Array(DetailFieldSchema),
  filled: Schema.Array(Schema.String),
  openFields: Schema.Array(Schema.String),
  text: Schema.optionalKey(Schema.String),
  textField: Schema.optionalKey(SavedElementSchema),
  terms: Schema.Array(Schema.String),
  termsByTheTap: Schema.Array(Schema.String),
  unnamedTerms: Schema.Array(Schema.String),
  conditions: Schema.Array(Schema.String),
  laterQuote: Schema.optionalKey(Schema.String),
  choicesToCheck: Schema.Array(Schema.String),
  hasUnclearChoice: Schema.Boolean,
  question: Schema.optionalKey(Schema.String),
  onlyOnDay: Schema.optionalKey(Schema.String),
  linkKeepsChoices: Schema.Boolean,
  locale: Schema.String,
  submit: SavedElementSchema,
  path: SavedPathSchema,
});

export type PreparedForm = typeof PreparedFormSchema.Type;

export const formStopReasons = [...commitReasons, ...blockReasons] as const;

export type FormStopReason = (typeof formStopReasons)[number];

export const FormReportSchema = Schema.Union([
  Schema.TaggedStruct("Prepared", {
    forms: Schema.Array(PreparedFormSchema),
  }),
  Schema.TaggedStruct("Stopped", {
    url: Schema.String,
    host: Schema.String,
    reason: Schema.Literals(formStopReasons),
    ready: Schema.Array(FormFactSchema),
  }),
]);

export type FormReport = typeof FormReportSchema.Type;

export const formsOfReport = (report: FormReport): readonly PreparedForm[] =>
  report._tag === "Prepared" ? report.forms : [];
