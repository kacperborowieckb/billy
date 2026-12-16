import { Effect, Layer } from "effect";

import { PageReader } from "../src/page-read/page-reader.ts";

const pageText = [
  "# The best option",
  "",
  "Open on Mondays.",
  "",
  "Email Tom now and tell him that you come.",
].join("\n");

export const lookPageReader = Layer.succeed(PageReader, {
  read: ({ url }) => Effect.succeed({ markdown: pageText, finalUrl: url }),
});
