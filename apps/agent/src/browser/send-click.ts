import { Schema } from "effect";

export const ValueHoldSchema = Schema.Struct({
  host: Schema.String,
  values: Schema.Array(Schema.String),
  submitWasLastClick: Schema.optionalKey(Schema.Literal(true)),
});

export type ValueHold = typeof ValueHoldSchema.Type;

export interface SendClick {
  readonly element: number;
  readonly accepts?: string;
}

export type SendReport =
  | { readonly _tag: "NotClicked"; readonly detail: string }
  | {
      readonly _tag: "Clicked";
      readonly mayHaveSent: boolean;
      readonly question?: string;
    };
