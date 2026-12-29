import { Option, Schema } from "effect";

import type { ResultSources } from "../approval/result-sources.ts";
import { markUntrustedContent } from "../notes/note.ts";
import type { TrustLevel } from "../notes/note.ts";
import { filesOperationKey } from "./file-tool-names.ts";

const WebJobTextSchema = Schema.Struct({
  sources: Schema.Array(Schema.String),
  links: Schema.String,
});

export interface WebJob {
  readonly trustLevel: TrustLevel;
  readonly sources: readonly string[];
  readonly links: readonly string[];
}

export const webJobText = ({
  trustLevel,
  sources,
  links,
}: WebJob): typeof WebJobTextSchema.Type => {
  const text = links.join("\n");
  return {
    sources,
    links:
      trustLevel === "untrusted" && text !== ""
        ? markUntrustedContent(text)
        : text,
  };
};

const decodeTextOfWebJob = Schema.decodeUnknownOption(
  Schema.Struct({ webJob: WebJobTextSchema })
);

export const webJobTextIn = (output: unknown) =>
  Option.map(decodeTextOfWebJob(output), ({ webJob }) => webJob);

export const readFileResultSources: ResultSources = {
  callKey: filesOperationKey("read"),
  sourcesOf: (_input, output) =>
    Option.match(webJobTextIn(output), {
      onNone: () => [],
      onSome: ({ sources }) => sources,
    }),
  ownAccountsOf: () => [],
};
