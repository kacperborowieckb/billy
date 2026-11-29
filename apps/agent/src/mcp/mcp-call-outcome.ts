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

interface InputRequiredResult {
  readonly resultType: "input_required";
  readonly inputRequests?: unknown;
  readonly requestState?: unknown;
}

const isInputRequired = (result: object): result is InputRequiredResult =>
  "resultType" in result && result.resultType === "input_required";

const inputRequiredOutcomeOf = (
  { inputRequests, requestState }: InputRequiredResult,
  sentArguments: Readonly<Record<string, unknown>>
): McpCallOutcome => {
  const form = serverQuestionFormOf(inputRequests);
  if (
    form === undefined ||
    (requestState !== undefined && typeof requestState !== "string")
  ) {
    return { _tag: "Failed", reason: "input_unsupported" };
  }
  return { _tag: "InputRequired", form, requestState, sentArguments };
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

const sentBackPartsOf = ({ requestState, form }: InputRequiredOutcome) => ({
  requestState,
  inputKey: form.inputKey,
  field: form.field,
  values: form.choices.map(({ value }) => value),
});

const questionWithoutSecret = (
  outcome: InputRequiredOutcome,
  scrub: Scrub
): McpCallOutcome => {
  const sentBack = sentBackPartsOf(outcome);
  if (JSON.stringify(scrub(sentBack)) !== JSON.stringify(sentBack)) {
    return { _tag: "Failed", reason: "input_unsupported" };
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
