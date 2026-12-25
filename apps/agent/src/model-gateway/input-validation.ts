import { asSchema, jsonSchema } from "ai";
import type { FlexibleSchema, JSONSchema7 } from "ai";
import { Result, Schema } from "effect";

export type InputValidation =
  | { readonly success: true; readonly value: unknown }
  | { readonly success: false; readonly error: Error };

export type ValidateInput = (
  input: unknown
) => InputValidation | PromiseLike<InputValidation>;

export type HelpWithInvalidInput = (input: unknown) => string;

export const effectInputSchema = <Input>(
  schema: Schema.Codec<Input, unknown>,
  shownSchema: Schema.Top = schema
): FlexibleSchema<Input> => {
  const decodeUnknown = Schema.decodeUnknownResult(schema, { errors: "all" });
  return jsonSchema<Input>(
    Schema.toJsonSchemaDocument(shownSchema).schema as JSONSchema7,
    {
      validate: (value) =>
        Result.match(decodeUnknown(value), {
          onSuccess: (decoded) => ({ success: true, value: decoded }),
          onFailure: (issue) => ({
            success: false,
            error: new Error(String(issue)),
          }),
        }),
    }
  );
};

export const inputValidationOf =
  <Input>(schema: FlexibleSchema<Input>): ValidateInput =>
  (input) =>
    asSchema(schema).validate?.(input) ?? { success: true, value: input };
