import { Effect, Option } from "effect";

import { ToolFailed } from "../model-gateway/agent-tool.ts";

export type PrivateQueryRefusalOf = (query: string) => Option.Option<string>;

export const refusedWhenPrivate = (
  query: string,
  privateQueryRefusalOf: PrivateQueryRefusalOf = Option.none
) =>
  Option.match(privateQueryRefusalOf(query), {
    onNone: () => Effect.void,
    onSome: (message) => Effect.fail(new ToolFailed({ message })),
  });
