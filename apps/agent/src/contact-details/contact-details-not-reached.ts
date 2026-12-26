import { Data } from "effect";

export class ContactDetailsNotReached extends Data.TaggedError(
  "ContactDetailsNotReached"
) {}
