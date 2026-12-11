import { Effect, Predicate } from "effect";

import type { DecidingArgument, DecidingArguments } from "./deciding-values.ts";
import type { CallGrant } from "./grant.ts";
import { valueSourceOf } from "./value-source.ts";

export type GrantCover = "Covered" | "ModelTextToReview" | "NotCovered";

const isModelText = ({ deciding }: DecidingArgument) =>
  deciding._tag === "Text" ||
  (deciding._tag === "Argument" && Predicate.isString(deciding.value));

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
  { boundArguments, boundedValueArguments }: CallGrant
) =>
  decidingArguments.pipe(
    Effect.map((all): GrantCover =>
      all.every(
        ({ argument }) =>
          boundArguments.has(argument) || boundedValueArguments.has(argument)
      )
        ? "Covered"
        : "NotCovered"
    ),
    Effect.orElseSucceed((): GrantCover => "NotCovered")
  );
