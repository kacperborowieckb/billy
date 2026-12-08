import { Effect } from "effect";

import { tracedValueSourcesOf } from "./deciding-values.ts";
import type { DecidingArguments } from "./deciding-values.ts";
import type { CallGrant } from "./grant.ts";

export const restIsInOwnerWords = (
  decidingArguments: Effect.Effect<DecidingArguments, unknown>,
  { argument }: CallGrant,
  ownerWords: string
) =>
  decidingArguments.pipe(
    Effect.map((all) =>
      tracedValueSourcesOf(
        all.filter((deciding) => deciding.argument !== argument),
        ownerWords
      ).every(({ source }) => source === "OwnerWords")
    ),
    Effect.orElseSucceed(() => false)
  );
