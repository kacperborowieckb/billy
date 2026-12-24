import type { PageProblem } from "@repo/billy-page/drawing";
import { Effect, Layer, Option, Schema } from "effect";

import { browserMillisHeader } from "../page-read/binding-page-reader.ts";
import { PageNotDrawn } from "./page-not-drawn.ts";
import type { PageNotDrawnReason } from "./page-not-drawn.ts";
import { PagePictures } from "./page-pictures.ts";
import type { DrawnPage, PagePictureRequest } from "./page-pictures.ts";

export interface PagePictureBinding {
  readonly quickAction?: (
    action: "snapshot",
    options: BrowserRunSnapshotOptions
  ) => Promise<Response>;
}

const phone = {
  width: 390,
  height: 844,
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
};

const drawnPage = "html[data-problems]";

const problemsAttribute = /<html\b[^>]*?\sdata-problems="(?<problems>[^"]*)"/iu;

const SnapshotAnswer = Schema.Struct({
  success: Schema.Literal(true),
  result: Schema.Struct({
    content: Schema.String,
    screenshot: Schema.Uint8ArrayFromBase64,
  }),
});

const ProblemsJson = Schema.fromJsonString(
  Schema.Array(
    Schema.Struct({
      kind: Schema.Literals([
        "unknown_value",
        "wrong_type",
        "unknown_part",
        "missing_name",
      ] satisfies PageProblem["kind"][]),
      at: Schema.String,
    })
  )
);

const decodeAnswer = Schema.decodeUnknownEffect(SnapshotAnswer);

const decodeProblems = Schema.decodeUnknownEffect(ProblemsJson);

const decodeMillis = Schema.decodeUnknownOption(
  Schema.FiniteFromString.check(Schema.isGreaterThanOrEqualTo(0))
);

const withPlainCharacters = (attribute: string) =>
  attribute
    .replaceAll("&quot;", '"')
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&nbsp;", " ")
    .replaceAll("&amp;", "&");

const problemsOf = (content: string) =>
  decodeProblems(
    withPlainCharacters(
      problemsAttribute.exec(content)?.groups?.["problems"] ?? ""
    )
  );

const notDrawn = (reason: PageNotDrawnReason, browserMillis = 0) =>
  new PageNotDrawn({ reason, browserMillis });

const responseOf = (
  binding: PagePictureBinding | undefined,
  { document, timeoutMillis }: PagePictureRequest
) => {
  if (typeof binding?.quickAction !== "function") {
    return Effect.fail(notDrawn("binding_unavailable"));
  }
  const { quickAction } = binding;
  return Effect.tryPromise({
    try: async () =>
      await quickAction.call(binding, "snapshot", {
        html: document,
        viewport: phone,
        waitForSelector: { selector: drawnPage, timeout: timeoutMillis },
        formats: ["content", "screenshot"],
        screenshotOptions: { type: "jpeg" },
        cacheTTL: 0,
      }),
    catch: () => notDrawn("request_failed"),
  });
};

const drawnPageOf = Effect.fnUntraced(function* drawnPageOf(
  response: Response
) {
  const browserMillis = Option.getOrElse(
    decodeMillis(response.headers.get(browserMillisHeader)),
    () => 0
  );
  if (!response.ok) {
    return yield* notDrawn("request_failed", browserMillis);
  }
  return yield* Effect.tryPromise(() => response.json()).pipe(
    Effect.flatMap(decodeAnswer),
    Effect.flatMap(({ result }) =>
      Effect.map(problemsOf(result.content), (problems): DrawnPage => ({
        picture: result.screenshot,
        problems,
        browserMillis,
      }))
    ),
    Effect.mapError(() => notDrawn("invalid_response", browserMillis))
  );
});

export const bindingPagePictures = (binding: PagePictureBinding | undefined) =>
  Layer.succeed(PagePictures, {
    draw: (request) =>
      responseOf(binding, request).pipe(
        Effect.flatMap(drawnPageOf),
        Effect.timeoutOrElse({
          duration: `${request.timeoutMillis} millis`,
          orElse: () => Effect.fail(notDrawn("timed_out")),
        })
      ),
  });
