import { Cause, Predicate } from "effect";

export const failureNameOf = (cause: Cause.Cause<unknown>) => {
  const failure = Cause.squash(cause);
  if (Predicate.hasProperty(failure, "_tag")) {
    return String(failure._tag);
  }
  return failure instanceof Error ? failure.name : typeof failure;
};
