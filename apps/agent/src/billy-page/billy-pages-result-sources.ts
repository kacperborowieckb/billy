import { Option, Schema } from "effect";

import type { ResultSources } from "../approval/result-sources.ts";
import { billyPagesToolName } from "./billy-page-values.ts";

const OwnAccountsSchema = Schema.Struct({
  ownAccounts: Schema.Array(Schema.String),
});

const decodeOwnAccounts = Schema.decodeUnknownOption(OwnAccountsSchema);

export const ownAccountsOutputOf = (
  connections: readonly string[]
): Partial<typeof OwnAccountsSchema.Type> =>
  connections.length === 0 ? {} : { ownAccounts: connections };

export const billyPagesResultSources: ResultSources = {
  toolName: billyPagesToolName,
  sourcesOf: () => [],
  ownAccountsOf: (_input, output) =>
    Option.match(decodeOwnAccounts(output), {
      onNone: () => [],
      onSome: ({ ownAccounts }) => ownAccounts,
    }),
};
