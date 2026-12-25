import { Option, Schema } from "effect";

import type { ResultSources } from "../approval/result-sources.ts";
import { markUntrustedContent } from "../notes/note.ts";
import { readFileToolName } from "./file-tool-names.ts";

const WebJobTextSchema = Schema.Struct({
  sources: Schema.Array(Schema.String),
  links: Schema.String,
});

export interface WebJob {
  readonly sources: readonly string[];
  readonly links: readonly string[];
}

export const webJobText = ({
  sources,
  links,
}: WebJob): typeof WebJobTextSchema.Type => ({
  sources,
  links: links.length === 0 ? "" : markUntrustedContent(links.join("\n")),
});

const decodeTextOfWebJob = Schema.decodeUnknownOption(
  Schema.Struct({ webJob: WebJobTextSchema })
);

export const webJobTextIn = (output: unknown) =>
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
