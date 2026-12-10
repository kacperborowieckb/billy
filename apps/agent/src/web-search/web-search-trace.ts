import { Option, Schema } from "effect";

import { removedFromTrace } from "../tracing/read-tool-trace.ts";
import type { ReadToolTrace } from "../tracing/read-tool-trace.ts";
import { searchWebToolName } from "./web-search-names.ts";
import { withoutQueriesOfSummaries } from "./web-search-summary.ts";

const decodeLimit = Schema.decodeUnknownOption(
  Schema.Struct({ limit: Schema.Int })
);

const decodeFoundResults = Schema.decodeUnknownOption(
  Schema.Struct({
    provider: Schema.String,
    results: Schema.Array(Schema.Unknown),
  })
);

export const webSearchTrace: ReadToolTrace = {
  toolName: searchWebToolName,
  inputOf: (input) => ({
    query: removedFromTrace,
    ...Option.getOrUndefined(decodeLimit(input)),
  }),
  resultOf: (value) =>
    Option.match(decodeFoundResults(value), {
      onNone: () => removedFromTrace,
      onSome: ({ provider, results }) => ({
        provider,
        resultCount: results.length,
      }),
    }),
  withoutSummaryContent: (text) =>
    withoutQueriesOfSummaries(text, removedFromTrace),
};
