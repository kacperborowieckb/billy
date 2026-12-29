import { Effect, Layer, Option, Schema } from "effect";

import type { PageReadFailureReason } from "../personal-agent/storage-values.ts";
import { checkScreenOf } from "./check-screen.ts";
import { PageReadFailed } from "./page-read-failed.ts";
import { PageReader } from "./page-reader.ts";
import type { PageReadRequest, ReadPage } from "./page-reader.ts";
import { visibleTextOf } from "./short-markdown.ts";

export interface PageReadBinding {
  readonly quickAction?: (
    action: "markdown",
    options: BrowserRunMarkdownOptions
  ) => Promise<Response>;
}

type ReadingBinding = Required<PageReadBinding>;

export const browserMillisHeader = "X-Browser-Ms-Used";

const MarkdownAnswer = Schema.Struct({
  success: Schema.Literal(true),
  result: Schema.String,
  meta: Schema.Struct({
    status: Schema.Number,
    title: Schema.optionalKey(Schema.String),
    finalUrl: Schema.optionalKey(Schema.String),
  }),
});

type PageMeta = (typeof MarkdownAnswer.Type)["meta"];

const decodeAnswer = Schema.decodeUnknownEffect(MarkdownAnswer);

const decodeBrowserMillis = Schema.decodeUnknownOption(
  Schema.FiniteFromString.check(Schema.isGreaterThanOrEqualTo(0))
);

const failedBecause = (
  reason: PageReadFailureReason,
  browserMillis?: number | undefined
) =>
  new PageReadFailed(
    browserMillis === undefined ? { reason } : { reason, browserMillis }
  );

const canRead = (
  binding: PageReadBinding | undefined
): binding is ReadingBinding => typeof binding?.quickAction === "function";

const browserMillisOf = (response: Response) =>
  Option.getOrUndefined(
    decodeBrowserMillis(response.headers.get(browserMillisHeader))
  );

const failureOfPage = (
  page: ReadPage,
  { status, title = "" }: PageMeta
): PageReadFailureReason | undefined => {
  const screen = checkScreenOf({
    url: page.finalUrl,
    title,
    text: visibleTextOf(page.markdown),
  });
  if (status === 403 || screen === "challenge") {
    return "blocked";
  }
  if (status === 429) {
    return "rate_limited";
  }
  if (screen === "block_page") {
    return "blocked";
  }
  return status >= 400 ? "page_error" : undefined;
};

const failureOfAnswerStatus = (status: number): PageReadFailureReason =>
  status === 429 ? "rate_limited" : "request_failed";

const responseOf = (
  binding: PageReadBinding | undefined,
  { url, navigationTimeoutMillis }: PageReadRequest
) =>
  canRead(binding)
    ? Effect.tryPromise({
        try: async () =>
          await binding.quickAction("markdown", {
            url,
            gotoOptions: {
              timeout: navigationTimeoutMillis,
              waitUntil: "networkidle2",
            },
            bestAttempt: true,
          }),
        catch: () => failedBecause("request_failed"),
      })
    : Effect.fail(failedBecause("binding_unavailable"));

const readPageOf = (
  response: Response,
  requestedUrl: string
): Effect.Effect<ReadPage, PageReadFailed> => {
  const browserMillis = browserMillisOf(response);
  if (!response.ok) {
    return Effect.fail(
      failedBecause(failureOfAnswerStatus(response.status), browserMillis)
    );
  }
  return Effect.tryPromise(() => response.json()).pipe(
    Effect.flatMap(decodeAnswer),
    Effect.mapError(() => failedBecause("invalid_response", browserMillis)),
    Effect.flatMap(({ result, meta }) => {
      const page: ReadPage = {
        markdown: result,
        finalUrl: meta.finalUrl ?? requestedUrl,
        ...(browserMillis === undefined ? {} : { browserMillis }),
      };
      const failure = failureOfPage(page, meta);
      return failure === undefined
        ? Effect.succeed(page)
        : Effect.fail(failedBecause(failure, browserMillis));
    })
  );
};

export const bindingPageReader = (binding: PageReadBinding | undefined) =>
  Layer.succeed(PageReader, {
    read: (request: PageReadRequest) =>
      responseOf(binding, request).pipe(
        Effect.flatMap((response) => readPageOf(response, request.url)),
        Effect.timeoutOrElse({
          duration: `${request.timeoutMillis} millis`,
          orElse: () => Effect.fail(failedBecause("timed_out")),
        })
      ),
  });
