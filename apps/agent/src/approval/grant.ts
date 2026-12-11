import type { Effect, Option } from "effect";

import type { GrantBounds } from "./grant-bound.ts";

export interface GrantOffer {
  readonly kind: string;
  readonly bounds: GrantBounds;
  readonly words: string;
}

export interface CallGrant {
  readonly kind: string;
  readonly boundArguments: ReadonlySet<string>;
  readonly boundedValueArguments: ReadonlySet<string>;
  readonly idsNotReadFromContainer: ReadonlySet<string>;
  readonly isCoveredBy: (bounds: GrantBounds) => Effect.Effect<boolean>;
  readonly offer: Effect.Effect<Option.Option<GrantOffer>>;
}

export const grantKindOf = (catalogId: string, tool: string) =>
  `${catalogId}/${tool}`;

export const calledToolOfGrantKind = (kind: string) => {
  const separator = kind.indexOf("/");
  return separator === -1
    ? { catalogId: kind, tool: "" }
    : { catalogId: kind.slice(0, separator), tool: kind.slice(separator + 1) };
};
