import { Option, Schema } from "effect";

import type { McpCallOutcome } from "./mcp-hub-contract.ts";
import { resultOutcomeOf } from "./mcp-hub-results.ts";
import { serverQuestionFormOf } from "./mcp-server-form.ts";
import type { ServerQuestionChoice } from "./mcp-server-form.ts";

export const definitionForCallOf = <
  Tool extends { readonly outputSchema?: unknown },
>({
  outputSchema: _resultsAreUntrustedText,
  ...tool
}: Tool) => tool;

const InputRequiredMarkSchema = Schema.Struct({
  resultType: Schema.Literal("input_required"),
});

const InputRequiredResultSchema = Schema.Struct({
  resultType: Schema.Literal("input_required"),
  inputRequests: Schema.optionalKey(Schema.Unknown),
  requestState: Schema.optionalKey(Schema.String),
});

const isInputRequired = Schema.is(InputRequiredMarkSchema);

const decodeInputRequired = Schema.decodeUnknownOption(
  InputRequiredResultSchema
);

const unsupportedInput: McpCallOutcome = {
  _tag: "Failed",
  reason: "input_unsupported",
};

const inputRequiredOutcomeOf = (
  result: unknown,
  sentArguments: Readonly<Record<string, unknown>>
): McpCallOutcome => {
  const decoded = Option.getOrUndefined(decodeInputRequired(result));
  const form =
    decoded === undefined
      ? undefined
      : serverQuestionFormOf(decoded.inputRequests);
  return decoded === undefined || form === undefined
    ? unsupportedInput
    : {
        _tag: "InputRequired",
        form,
        requestState: decoded.requestState,
        sentArguments,
      };
};

export const callOutcomeOf = (
  result: Parameters<typeof resultOutcomeOf>[0],
  sentArguments: Readonly<Record<string, unknown>>
): McpCallOutcome =>
  isInputRequired(result)
    ? inputRequiredOutcomeOf(result, sentArguments)
    : resultOutcomeOf(result);

type Scrub = <Value>(value: Value) => Value;

type InputRequiredOutcome = Extract<
  McpCallOutcome,
  { readonly _tag: "InputRequired" }
>;

const keptExactPartsOf = ({ requestState, form }: InputRequiredOutcome) => ({
  requestState,
  inputKey: form.inputKey,
  field: form.field,
  values: form.choices.map(({ value }) => value),
  labels: form.choices.map(({ label }) => label),
});

const questionWithoutSecret = (
  outcome: InputRequiredOutcome,
  scrub: Scrub
): McpCallOutcome => {
  const sentBack = keptExactPartsOf(outcome);
  if (JSON.stringify(scrub(sentBack)) !== JSON.stringify(sentBack)) {
    return unsupportedInput;
  }
  const shownChoice = ({ value, label }: ServerQuestionChoice) => ({
    value,
    label: scrub(label),
  });
  const [first, ...rest] = outcome.form.choices;
  return {
    ...outcome,
    form: {
      ...outcome.form,
      message: scrub(outcome.form.message),
      choices: [shownChoice(first), ...rest.map(shownChoice)],
    },
  };
};

export const outcomeWithoutSecret = (
  outcome: McpCallOutcome,
  scrub: Scrub
): McpCallOutcome =>
  outcome._tag === "InputRequired"
    ? questionWithoutSecret(outcome, scrub)
    : scrub(outcome);
