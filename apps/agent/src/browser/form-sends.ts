import { Data, Schema } from "effect";

export const formSendsVar = "BROWSER_FORM_SENDS";

export const formSendsSettings = ["on", "off"] as const;

export const FormSendsSchema = Schema.Literals(formSendsSettings);

export type FormSends = typeof FormSendsSchema.Type;

export class FormSendsInvalid extends Data.TaggedError("FormSendsInvalid") {
  override readonly message = `${formSendsVar}: missing or not one of ${formSendsSettings.join(", ")}`;
}
