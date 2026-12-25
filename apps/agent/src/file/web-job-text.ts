import { Option, Schema } from "effect";

import type { ResultSources } from "../approval/result-sources.ts";
import { readFileToolName } from "./file-tool-names.ts";

const WebJobTextSchema = Schema.Struct({
  sources: Schema.Array(Schema.String),
  links: Schema.Array(Schema.String),
});

export type WebJobText = typeof WebJobTextSchema.Type;

const decodeTextOfWebJob = Schema.decodeUnknownOption(
  Schema.Struct({ webJob: WebJobTextSchema })
);

export const webJobTextIn = (output: unknown): Option.Option<WebJobText> =>
  Option.map(decodeTextOfWebJob(output), ({ webJob }) => webJob);

export const readFileResultSources: ResultSources = {
  toolName: readFileToolName,
  sourcesOf: (_input, output) =>
    Option.match(webJobTextIn(output), {
      onNone: () => [],
      onSome: ({ sources }) => sources,
    }),
  ownAccountsOf: () => [],
};
