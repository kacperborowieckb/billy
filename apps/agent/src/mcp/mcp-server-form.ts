import { Schema } from "effect";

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

type Choices = ServerQuestionForm["choices"];

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isStringArray = (value: unknown): value is readonly string[] =>
  Array.isArray(value) && value.every((item) => typeof item === "string");

const nonEmpty = (
  choices: readonly ServerQuestionChoice[]
): Choices | undefined => {
  const [first, ...rest] = choices;
  return first === undefined || choices.length > maxChoices
    ? undefined
    : [first, ...rest];
};

const enumChoicesOf = (field: Readonly<Record<string, unknown>>) => {
  const values = field["enum"];
  const names = field["enumNames"];
  if (!isStringArray(values) || field["type"] !== "string") {
    return;
  }
  if (
    names !== undefined &&
    !(isStringArray(names) && names.length === values.length)
  ) {
    return;
  }
  return nonEmpty(
    values.map((value, index) => ({
      value,
      label: (isStringArray(names) ? names[index] : undefined) ?? value,
    }))
  );
};

const titledChoiceOf = (option: unknown): ServerQuestionChoice | undefined => {
  if (!isRecord(option) || typeof option["const"] !== "string") {
    return;
  }
  const { title } = option;
  if (title !== undefined && typeof title !== "string") {
    return;
  }
  return { value: option["const"], label: title ?? option["const"] };
};

const oneOfChoicesOf = (field: Readonly<Record<string, unknown>>) => {
  const options = field["oneOf"];
  if (!Array.isArray(options) || (field["type"] ?? "string") !== "string") {
    return;
  }
  const choices = options.map(titledChoiceOf);
  return choices.every((choice) => choice !== undefined)
    ? nonEmpty(choices)
    : undefined;
};

const booleanChoices: Choices = [
  { value: true, label: booleanYesLabel },
  { value: false, label: booleanNoLabel },
];

const choicesOf = (field: unknown): Choices | undefined => {
  if (!isRecord(field)) {
    return;
  }
  if (field["type"] === "boolean") {
    return booleanChoices;
  }
  return "enum" in field ? enumChoicesOf(field) : oneOfChoicesOf(field);
};

const onlyEntryOf = (value: unknown) => {
  if (!isRecord(value)) {
    return;
  }
  const entries = Object.entries(value);
  return entries.length === 1 ? entries[0] : undefined;
};

const formParamsOf = (request: unknown) => {
  if (!isRecord(request) || request["method"] !== "elicitation/create") {
    return;
  }
  const { params } = request;
  if (
    !isRecord(params) ||
    (params["mode"] ?? "form") !== "form" ||
    typeof params["message"] !== "string"
  ) {
    return;
  }
  return { message: params["message"], schema: params["requestedSchema"] };
};

export const serverQuestionFormOf = (
  inputRequests: unknown
): ServerQuestionForm | undefined => {
  const request = onlyEntryOf(inputRequests);
  const form = request === undefined ? undefined : formParamsOf(request[1]);
  if (request === undefined || form === undefined || !isRecord(form.schema)) {
    return;
  }
  if (form.schema["type"] !== "object") {
    return;
  }
  const field = onlyEntryOf(form.schema["properties"]);
  const choices = field === undefined ? undefined : choicesOf(field[1]);
  if (field === undefined || choices === undefined) {
    return;
  }
  return {
    inputKey: request[0],
    message: form.message,
    field: field[0],
    choices,
  };
};
