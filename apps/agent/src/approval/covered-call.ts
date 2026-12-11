import { Effect, Predicate } from "effect";

import type { DecidingArgument, DecidingArguments } from "./deciding-values.ts";
import type { CallGrant } from "./grant.ts";
import { valueSourceOf } from "./value-source.ts";

export type GrantCover = "Covered" | "ModelTextToReview" | "NotCovered";

const isWrittenValue = (value: unknown): boolean => {
  if (Predicate.isString(value)) {
    return true;
  }
  if (Array.isArray(value)) {
    return value.length > 0 && value.every(isWrittenValue);
  }
  return (
    Predicate.isObject(value) &&
    Object.keys(value).length > 0 &&
    Object.values(value).every(
      (item) =>
        isWrittenValue(item) ||
        Predicate.isNumber(item) ||
        Predicate.isBoolean(item) ||
        item === null
    )
  );
};

const isModelText = ({ deciding }: DecidingArgument) =>
  deciding._tag === "Text" ||
  (deciding._tag === "Argument" && isWrittenValue(deciding.value));

const coverOfRest = (
  rest: DecidingArguments,
  ownerWords: string
): GrantCover => {
  const outside = rest.filter(
    ({ deciding }) => valueSourceOf(deciding, ownerWords) === "Outside"
  );
  if (outside.length === 0) {
    return "Covered";
  }
  return outside.every(isModelText) ? "ModelTextToReview" : "NotCovered";
};

export const grantCoverOf = (
  decidingArguments: Effect.Effect<DecidingArguments, unknown>,
  { boundArguments }: CallGrant,
  ownerWords: string
) =>
  decidingArguments.pipe(
    Effect.map((all) =>
      coverOfRest(
        all.filter((deciding) => !boundArguments.has(deciding.argument)),
        ownerWords
      )
    ),
    Effect.orElseSucceed((): GrantCover => "NotCovered")
  );

export const codeCheckedCoverOf = (
  decidingArguments: Effect.Effect<DecidingArguments, unknown>,
  { boundArguments, boundedValueArguments, idsNotReadFromContainer }: CallGrant,
  frozenArguments: ReadonlySet<string>
) =>
  decidingArguments.pipe(
    Effect.map((all): GrantCover =>
      all.every(
        ({ argument }) =>
          (boundArguments.has(argument) ||
            boundedValueArguments.has(argument) ||
            frozenArguments.has(argument)) &&
          !idsNotReadFromContainer.has(argument)
      )
        ? "Covered"
        : "NotCovered"
    ),
    Effect.orElseSucceed((): GrantCover => "NotCovered")
  );
