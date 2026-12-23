import { Schema } from "effect";

export const JobParentSchema = Schema.Struct({
  eventId: Schema.String,
  subjectId: Schema.optionalKey(Schema.String),
});
