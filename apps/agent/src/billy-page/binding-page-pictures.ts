import {
  copyViewports,
  drawnPageSelector,
  pdfPaper,
} from "@repo/billy-page/copy";
import type { PageProblem } from "@repo/billy-page/drawing";
import { Effect, Layer, Option, Schema } from "effect";

import { browserMillisHeader } from "../page-read/binding-page-reader.ts";
import { PageNotDrawn } from "./page-not-drawn.ts";
import type { PageNotDrawnReason } from "./page-not-drawn.ts";
import { PagePictures, phoneScreen } from "./page-pictures.ts";
import type { PagePictureRequest, PageScreen } from "./page-pictures.ts";

interface PageActions {
  (action: "snapshot", options: BrowserRunSnapshotOptions): Promise<Response>;
  (
    action: "screenshot",
    options: BrowserRunScreenshotOptions
  ): Promise<Response>;
  (action: "pdf", options: BrowserRunPDFOptions): Promise<Response>;
  (action: "content", options: BrowserRunContentOptions): Promise<Response>;
}

export interface PagePictureBinding {
  readonly quickAction?: PageActions;
}

const phone = {
  ...phoneScreen,
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
};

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

const TablesJson = Schema.fromJsonString(
  Schema.Array(
    Schema.Struct({
      name: Schema.String,
      rows: Schema.Array(
        Schema.Array(Schema.Union([Schema.Finite, Schema.String]))
      ),
    })
  )
);

const decodeSnapshot = Schema.decodeUnknownEffect(
  Schema.Struct({
    success: Schema.Literal(true),
    result: Schema.Struct({
      content: Schema.String,
      screenshot: Schema.Uint8ArrayFromBase64,
    }),
  })
);

const decodeContent = Schema.decodeUnknownEffect(
  Schema.Struct({ success: Schema.Literal(true), result: Schema.String })
);

const decodeProblems = Schema.decodeUnknownEffect(ProblemsJson);

const decodeHeight = Schema.decodeUnknownEffect(
  Schema.FiniteFromString.check(Schema.isGreaterThan(0))
);

const decodeTables = Schema.decodeUnknownEffect(TablesJson);

const decodeMillis = Schema.decodeUnknownOption(
  Schema.FiniteFromString.check(Schema.isGreaterThanOrEqualTo(0))
);

const withPlainCharacters = (attribute: string) =>
  attribute
    .replaceAll("&quot;", '"')
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&nbsp;", " ")
    .replaceAll("&amp;", "&");

const rootTag = /<html\b(?:[^>"]|"[^"]*")*>/iu;

const rootAttribute = (content: string, name: string) => {
  const [root = ""] = rootTag.exec(content) ?? [];
  const value = new RegExp(`\\s${name}="(?<value>[^"]*)"`, "iu").exec(root);
  return withPlainCharacters(value?.groups?.["value"] ?? "");
};

const notDrawn = (reason: PageNotDrawnReason, browserMillis = 0) =>
  new PageNotDrawn({ reason, browserMillis });

const pictureOptionsOf = (screen: PageScreen | undefined) => ({
  type: "jpeg" as const,
  ...(screen === undefined
    ? {}
    : {
        captureBeyondViewport: true,
        clip: {
          x: 0,
          y: screen.top,
          width: phoneScreen.width,
          height: screen.height,
        },
      }),
});

const drawnPageOptions = (
  { document, timeoutMillis }: PagePictureRequest,
  viewport: NonNullable<BrowserRunBaseOptions["viewport"]>
) => ({
  html: document,
  viewport,
  waitForSelector: {
    selector: drawnPageSelector(viewport.width),
    timeout: timeoutMillis,
  },
  cacheTTL: 0,
});

const canDraw = (
  binding: PagePictureBinding | undefined
): binding is Required<PagePictureBinding> =>
  typeof binding?.quickAction === "function";

const drawnWith =
  <Drawn extends Readonly<Record<string, unknown>>>(
    binding: PagePictureBinding | undefined,
    ask: (
      browser: Required<PagePictureBinding>,
      request: PagePictureRequest
    ) => Promise<Response>,
    read: (response: Response) => Effect.Effect<Drawn, unknown>
  ) =>
  (request: PagePictureRequest) =>
    Effect.gen(function* drawnWithEffect() {
      if (!canDraw(binding)) {
        return yield* notDrawn("binding_unavailable");
      }
      const response = yield* Effect.tryPromise({
        try: async () => await ask(binding, request),
        catch: () => notDrawn("request_failed"),
      });
      const browserMillis = Option.getOrElse(
        decodeMillis(response.headers.get(browserMillisHeader)),
        () => 0
      );
      if (!response.ok) {
        return yield* notDrawn("request_failed", browserMillis);
      }
      const drawn = yield* read(response).pipe(
        Effect.mapError(() => notDrawn("invalid_response", browserMillis))
      );
      return { ...drawn, browserMillis };
    }).pipe(
      Effect.timeoutOrElse({
        duration: `${request.timeoutMillis} millis`,
        orElse: () => Effect.fail(notDrawn("timed_out")),
      })
    );

const readSnapshot = Effect.fnUntraced(function* readSnapshot(
  response: Response
) {
  const answer = yield* Effect.tryPromise(() => response.json());
  const { result } = yield* decodeSnapshot(answer);
  return {
    picture: result.screenshot,
    problems: yield* decodeProblems(
      rootAttribute(result.content, "data-problems")
    ),
    height: yield* decodeHeight(
      rootAttribute(result.content, "data-drawn-height")
    ),
  };
});

const readTables = Effect.fnUntraced(function* readTables(response: Response) {
  const answer = yield* Effect.tryPromise(() => response.json());
  const { result } = yield* decodeContent(answer);
  return { tables: yield* decodeTables(rootAttribute(result, "data-tables")) };
});

const readFileOf = (mediaType: string) =>
  Effect.fnUntraced(function* readFile(response: Response) {
    const buffer = yield* Effect.tryPromise(() => response.arrayBuffer());
    return response.headers.get("Content-Type")?.startsWith(mediaType) ===
      true && buffer.byteLength > 0
      ? { bytes: new Uint8Array(buffer) }
      : yield* Effect.fail("The answer is not the file");
  });

export const bindingPagePictures = (binding: PagePictureBinding | undefined) =>
  Layer.succeed(PagePictures, {
    draw: drawnWith(
      binding,
      (browser, request) =>
        browser.quickAction("snapshot", {
          ...drawnPageOptions(request, phone),
          formats: ["content", "screenshot"],
          screenshotOptions: pictureOptionsOf(request.screen),
        }),
      readSnapshot
    ),
    drawWholePage: drawnWith(
      binding,
      (browser, request) =>
        browser.quickAction("screenshot", {
          ...drawnPageOptions(request, phone),
          screenshotOptions: { type: "png", fullPage: true },
        }),
      readFileOf("image/png")
    ),
    print: drawnWith(
      binding,
      (browser, request) =>
        browser.quickAction("pdf", {
          ...drawnPageOptions(request, copyViewports.pdf),
          pdfOptions: pdfPaper,
        }),
      readFileOf("application/pdf")
    ),
    readTables: drawnWith(
      binding,
      (browser, request) =>
        browser.quickAction("content", drawnPageOptions(request, phone)),
      readTables
    ),
  });
