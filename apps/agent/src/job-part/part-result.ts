import { Schema } from "effect";

export const PartResultSchema = Schema.Struct({
  text: Schema.String,
  links: Schema.Array(Schema.String),
  sources: Schema.Array(Schema.String),
  screenshots: Schema.Array(Schema.String),
});

export type PartResult = typeof PartResultSchema.Type;
