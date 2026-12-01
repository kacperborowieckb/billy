import type { JSONSchema7, JSONValue } from "ai";
import { Effect, Predicate } from "effect";

import { boundedPartOf } from "../bounded-value.ts";

export const removedInputText = "[Input removed from the history]";

export const removedTextValuesText = "[Text values removed from the history]";

export const removedInputStub = { removed: removedInputText };

export type InputJsonSchemaSource = () =>
  | JSONSchema7
  | PromiseLike<JSONSchema7>;

export const withTextValuesRemoved = (
  kept: unknown,
  complete: boolean,
  input: unknown
): JSONValue => {
  if (complete) {
    return input as JSONValue;
  }
  return Predicate.isObject(kept)
    ? ({ ...kept, removed: removedTextValuesText } as JSONValue)
    : removedInputStub;
};

export const storedInputOfSchema = (
  schemaOf: InputJsonSchemaSource,
  input: unknown
) =>
  Effect.promise(() => Promise.resolve(schemaOf())).pipe(
    Effect.map((schema) => {
      const { kept, complete } = boundedPartOf(schema, input);
      return withTextValuesRemoved(kept, complete, input);
    })
  );

export interface InputStored<Input> {
  readonly isInput: (value: unknown) => value is Input;
  readonly of: (input: Input) => JSONValue;
}

export const storedInputChoiceOf =
  <Input>(
    stored: InputStored<Input> | undefined,
    schemaOf: InputJsonSchemaSource
  ) =>
  (input: unknown): Effect.Effect<JSONValue> =>
    stored !== undefined && stored.isInput(input)
      ? Effect.succeed(stored.of(input))
      : storedInputOfSchema(schemaOf, input);
