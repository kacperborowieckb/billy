import { Schema } from "effect";

export const NonEmpty = Schema.String.pipe(Schema.check(Schema.isMinLength(1)));

export const HttpUrl = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^https?:\/\/\S+$/u))
);
