import { Option, Schema } from "effect";

import { removedFromTrace } from "../tracing/read-tool-trace.ts";
import type { ReadToolTrace } from "../tracing/read-tool-trace.ts";
import { readPageToolName } from "./page-read-names.ts";
import { withoutUrlsOfSummaries } from "./page-read-summary.ts";
import { pageHostOf } from "./page-url.ts";

const decodeUrl = Schema.decodeUnknownOption(
  Schema.Struct({ url: Schema.String })
);

const decodeReadPage = Schema.decodeUnknownOption(
  Schema.Struct({ characterCount: Schema.Int })
);

const tracedHostOf = (input: unknown) =>
  Option.match(decodeUrl(input), {
    onNone: () => removedFromTrace,
    onSome: ({ url }) => pageHostOf(url) || removedFromTrace,
  });

export const pageReadTrace: ReadToolTrace = {
  toolName: readPageToolName,
  inputOf: (input) => ({ host: tracedHostOf(input), url: removedFromTrace }),
  resultOf: (value) =>
    Option.match(decodeReadPage(value), {
      onNone: () => removedFromTrace,
      onSome: ({ characterCount }) => ({ status: "ok", characterCount }),
    }),
  withoutSummaryContent: (text) =>
    withoutUrlsOfSummaries(text, removedFromTrace),
};
