import { Predicate } from "effect";

export const requestedOpOf = (input: unknown): string | undefined =>
  Predicate.hasProperty(input, "op") && Predicate.isString(input.op)
    ? input.op
    : undefined;
