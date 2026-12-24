import type { PageProblem } from "@repo/billy-page/drawing";
import { Effect, Layer, Option, Schema } from "effect";

import { browserMillisHeader } from "../page-read/binding-page-reader.ts";
import { PageNotDrawn } from "./page-not-drawn.ts";
import type { PageNotDrawnReason } from "./page-not-drawn.ts";
import { PagePictures, phoneScreen } from "./page-pictures.ts";
import type { DrawnPage, PagePictureRequest } from "./page-pictures.ts";

export interface PagePictureBinding {
  readonly quickAction?: (
    action: "snapshot",
    options: BrowserRunSnapshotOptions
  ) => Promise<Response>;
}

const phone = {
  ...phoneScreen,
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
};

const drawnPage = "html[data-problems]";

const rootTag = /<html\b(?:[^>"]|"[^"]*")*>/iu;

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

const decodeHeight = Schema.decodeUnknownEffect(
  Schema.FiniteFromString.check(Schema.isGreaterThan(0))
);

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

const rootAttribute = (content: string, name: string) => {
  const [root = ""] = rootTag.exec(content) ?? [];
  const value = new RegExp(`\\s${name}="(?<value>[^"]*)"`, "iu").exec(root);
  return withPlainCharacters(value?.groups?.["value"] ?? "");
};

const notDrawn = (reason: PageNotDrawnReason, browserMillis = 0) =>
  new PageNotDrawn({ reason, browserMillis });

const pictureOptionsOf = (top: number | undefined) => ({
  type: "jpeg" as const,
  ...(top === undefined
    ? {}
    : { captureBeyondViewport: true, clip: { x: 0, y: top, ...phoneScreen } }),
});

const canDraw = (
  binding: PagePictureBinding | undefined
): binding is Required<PagePictureBinding> =>
  typeof binding?.quickAction === "function";

const responseOf = (
  binding: PagePictureBinding | undefined,
  { document, top, timeoutMillis }: PagePictureRequest
) => {
  if (!canDraw(binding)) {
    return Effect.fail(notDrawn("binding_unavailable"));
  }
  return Effect.tryPromise({
    try: async () =>
      await binding.quickAction("snapshot", {
        html: document,
        viewport: phone,
        waitForSelector: { selector: drawnPage, timeout: timeoutMillis },
        formats: ["content", "screenshot"],
        screenshotOptions: pictureOptionsOf(top),
        cacheTTL: 0,
      }),
    catch: () => notDrawn("request_failed"),
  });
};

const drawnPageOf = Effect.fnUntraced(function* drawnPageOf(
  response: Response
): Effect.fn.Return<DrawnPage, PageNotDrawn> {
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
      Effect.all({
        picture: Effect.succeed(result.screenshot),
        problems: decodeProblems(
          rootAttribute(result.content, "data-problems")
        ),
        height: decodeHeight(
          rootAttribute(result.content, "data-drawn-height")
        ),
        browserMillis: Effect.succeed(browserMillis),
      })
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
