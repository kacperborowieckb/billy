import { Option, Schema } from "effect";

import { unmarkUntrustedContent } from "../notes/note.ts";
import { pageHostOf } from "../page-read/page-url.ts";
import { removedFromTrace } from "../tracing/read-tool-trace.ts";
import type { ReadToolTrace } from "../tracing/read-tool-trace.ts";
import { runBrowserTaskToolName } from "./browser-task-names.ts";
import {
  browserStepKinds,
  browserTaskOutcomes,
  browserTaskReasons,
} from "./browser-task-result.ts";

const decodeOutput = Schema.decodeUnknownOption(
  Schema.Struct({
    outcome: Schema.Literals(browserTaskOutcomes),
    reason: Schema.optionalKey(Schema.Literals(browserTaskReasons)),
    steps: Schema.Array(Schema.Literals(browserStepKinds)),
    url: Schema.optionalKey(Schema.String),
  })
);

export const browserTaskTrace: ReadToolTrace = {
  toolName: runBrowserTaskToolName,
  inputOf: () => ({ goal: removedFromTrace }),
  resultOf: (value) =>
    Option.match(decodeOutput(value), {
      onNone: () => removedFromTrace,
      onSome: ({ url, ...result }) => ({
        ...result,
        ...(url === undefined
          ? {}
          : { host: pageHostOf(unmarkUntrustedContent(url).trim()) }),
      }),
    }),
  withoutSummaryContent: (text) => text,
};
