import { Option, Schema } from "effect";

import type { ResultSources } from "../approval/result-sources.ts";
import { holdsUntrustedContent } from "../notes/note.ts";
import { billyPagesToolName } from "./billy-page-values.ts";

const ServiceSourcesInput = Schema.Struct({
  sources: Schema.Array(
    Schema.Struct({
      kind: Schema.String,
      read: Schema.optionalKey(Schema.Struct({ connection: Schema.String })),
    })
  ),
});

const decodeSources = Schema.decodeUnknownOption(ServiceSourcesInput);

const connectionsOfInput = (input: unknown) =>
  Option.match(decodeSources(input), {
    onNone: () => [],
    onSome: ({ sources }) =>
      sources.flatMap(({ kind, read }) =>
        kind === "service" && read !== undefined ? [read.connection] : []
      ),
  });

const ResearchCallSchema = Schema.Struct({
  op: Schema.Literal("make"),
  sources: Schema.Array(Schema.Struct({ kind: Schema.Literal("research") })),
});

const UpdateCallSchema = Schema.Struct({ op: Schema.Literal("update") });

const isResearchMake = Schema.is(ResearchCallSchema);

const isUpdate = Schema.is(UpdateCallSchema);

export const showsOnlyTextOfItsJob = (input: unknown, output: unknown) =>
  isResearchMake(input) || (isUpdate(input) && !holdsUntrustedContent(output));

const OwnAccountsSchema = Schema.Struct({
  ownAccounts: Schema.Array(Schema.String),
});

const decodeOwnAccounts = Schema.decodeUnknownOption(OwnAccountsSchema);

export const ownAccountsOutputOf = (
  connections: readonly string[]
): Partial<typeof OwnAccountsSchema.Type> =>
  connections.length === 0 ? {} : { ownAccounts: [...new Set(connections)] };

export const billyPagesResultSources: ResultSources = {
  toolName: billyPagesToolName,
  sourcesOf: () => [],
  ownAccountsOf: (input, output) => [
    ...connectionsOfInput(input),
    ...Option.match(decodeOwnAccounts(output), {
      onNone: () => [],
      onSome: ({ ownAccounts }) => ownAccounts,
    }),
  ],
};
