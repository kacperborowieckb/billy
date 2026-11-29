import { Array as Arr, Option, pipe, Schema } from "effect";

import { quotedServiceText } from "./mcp-line-text.ts";

export const ServerQuestionValueSchema = Schema.Union([
  Schema.String,
  Schema.Boolean,
]);

export type ServerQuestionValue = typeof ServerQuestionValueSchema.Type;

export const ServerQuestionChoiceSchema = Schema.Struct({
  value: ServerQuestionValueSchema,
  label: Schema.String,
});

export type ServerQuestionChoice = typeof ServerQuestionChoiceSchema.Type;

export const ServerQuestionFormSchema = Schema.Struct({
  inputKey: Schema.String,
  message: Schema.String,
  field: Schema.String,
  choices: Schema.NonEmptyArray(ServerQuestionChoiceSchema),
});

export type ServerQuestionForm = typeof ServerQuestionFormSchema.Type;

export const booleanYesLabel = "Yes";

export const booleanNoLabel = "No";

const maxChoices = 10;

const maxListedLabelCharacters = 120;

export const listedLabelOf = (label: string) =>
  quotedServiceText(label, maxListedLabelCharacters) ?? "?";

const shownKeyOf = (label: string) => listedLabelOf(label).toLowerCase();

const labelsDiffer = (choices: Choices) =>
  new Set(choices.map(({ label }) => shownKeyOf(label))).size ===
  choices.length;

type Choices = ServerQuestionForm["choices"];

const BooleanFieldSchema = Schema.Struct({ type: Schema.Literal("boolean") });

const EnumFieldSchema = Schema.Struct({
  type: Schema.Literal("string"),
  enum: Schema.NonEmptyArray(Schema.String),
  enumNames: Schema.optionalKey(Schema.Array(Schema.String)),
});

const OneOfFieldSchema = Schema.Struct({
  type: Schema.optionalKey(Schema.Literal("string")),
  oneOf: Schema.NonEmptyArray(
    Schema.Struct({
      const: Schema.String,
      title: Schema.optionalKey(Schema.String),
    })
  ),
});

const FieldSchema = Schema.Union([
  EnumFieldSchema,
  OneOfFieldSchema,
  BooleanFieldSchema,
]);

type Field = typeof FieldSchema.Type;

const FormRequestSchema = Schema.Struct({
  method: Schema.Literal("elicitation/create"),
  params: Schema.Struct({
    mode: Schema.optionalKey(Schema.Literal("form")),
    message: Schema.String,
    requestedSchema: Schema.Struct({
      type: Schema.Literal("object"),
      properties: Schema.Record(Schema.String, Schema.Unknown),
      required: Schema.optionalKey(Schema.Array(Schema.String)),
    }),
  }),
});

const decodeRequests = Schema.decodeUnknownOption(
  Schema.Record(Schema.String, Schema.Unknown)
);

const decodeFormRequest = Schema.decodeUnknownOption(FormRequestSchema);

const decodeField = Schema.decodeUnknownOption(FieldSchema);

const booleanChoices: Choices = [
  { value: true, label: booleanYesLabel },
  { value: false, label: booleanNoLabel },
];

const withinLimit = (choices: Choices) =>
  choices.length <= maxChoices && labelsDiffer(choices) ? choices : undefined;

const choicesOf = (field: Field): Choices | undefined => {
  if ("oneOf" in field) {
    return withinLimit(
      pipe(
        field.oneOf,
        Arr.map((option) => ({
          value: option.const,
          label: option.title ?? option.const,
        }))
      )
    );
  }
  if (field.type === "boolean") {
    return booleanChoices;
  }
  const names = field.enumNames;
  if (names !== undefined && names.length !== field.enum.length) {
    return undefined;
  }
  return withinLimit(
    pipe(
      field.enum,
      Arr.map((value, index) => ({
        value,
        label: names?.[index] ?? value,
      }))
    )
  );
};

const onlyEntryOf = (record: Readonly<Record<string, unknown>>) => {
  const entries = Object.entries(record);
  return entries.length === 1 ? entries[0] : undefined;
};

const formRequestOf = (inputRequests: unknown) => {
  const requests = Option.getOrUndefined(decodeRequests(inputRequests));
  const only = requests === undefined ? undefined : onlyEntryOf(requests);
  if (only === undefined) {
    return;
  }
  const request = Option.getOrUndefined(decodeFormRequest(only[1]));
  return request === undefined ? undefined : { inputKey: only[0], request };
};

export const serverQuestionFormOf = (
  inputRequests: unknown
): ServerQuestionForm | undefined => {
  const found = formRequestOf(inputRequests);
  if (found === undefined) {
    return;
  }
  const { params } = found.request;
  const { properties, required = [] } = params.requestedSchema;
  const property = onlyEntryOf(properties);
  if (required.some((name) => name !== property?.[0])) {
    return;
  }
  const field =
    property === undefined
      ? undefined
      : Option.getOrUndefined(decodeField(property[1]));
  const choices = field === undefined ? undefined : choicesOf(field);
  if (property === undefined || choices === undefined) {
    return;
  }
  return {
    inputKey: found.inputKey,
    message: params.message,
    field: property[0],
    choices,
  };
};
