import { Effect, Option, Schema } from "effect";

import { resultSources } from "../approval/result-sources.ts";
import { startBackgroundJobToolName } from "../background-job/start-background-job-tool-name.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { runBrowserTaskToolName } from "../browser-task/browser-task-names.ts";
import type { Journal } from "../journal/journal.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import { readResultOfData } from "../model-gateway/script-read.ts";
import type {
  ScriptReadSink,
  ToolReadResult,
} from "../model-gateway/script-read.ts";
import type { RecordToolCost } from "../model-gateway/usage-ledger.ts";
import { unmarkUntrustedContent } from "../notes/note.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type { RecordedToolServices } from "../personal-agent/recorded-tool.ts";
import { changingNothing } from "../receipt/tool-change.ts";
import { pageDestinationOf, readPageToolName } from "./page-read-names.ts";
import type { PageReadOutcome } from "./page-read-outcome.ts";
import {
  browserCostUsdOf,
  browserMillisOf,
  journalPageRead,
  readPageOutcome,
} from "./page-read-outcome.ts";
import { pageReadSummaryOf } from "./page-read-summary.ts";
import type { PageReader } from "./page-reader.ts";
import { PageUrl, pageHostOf } from "./page-url.ts";
import { readPageOutputOf } from "./read-page-output.ts";
import type { ReadPageOutput } from "./read-page-output.ts";
import { shownPageTextOf } from "./shown-page-text.ts";
import type { ShownPageRequest } from "./shown-page-text.ts";

export const pageReadFailedMessage =
  "The page could not be read. Tell the Owner that the page could not be read, and never answer as if you had read it.";

export const pageReadBlockedMessage = `The site showed a check or a block page in place of the page, so the page was not read. Another read now gives the same screen. A browser sometimes gets the page, but do not promise it. If you have ${runBrowserTaskToolName}, look at the page with it. If you do not have it but have ${startBackgroundJobToolName}, a Background Job can use the browser. If you have neither, tell the Owner that the site did not let you read the page. Never answer as if you had read it.`;

const ReadPageInput = Schema.Struct({
  url: PageUrl.pipe(
    Schema.annotate({
      description:
        "The URL of the page, exactly as the Owner wrote it or as a search_web or read_page result gave it.",
    })
  ),
  find: Schema.optionalKey(
    Schema.Array(
      Schema.String.pipe(Schema.check(Schema.isPattern(/\S/u)))
    ).pipe(
      Schema.annotate({
        description:
          "Words to look for in the whole page, in the language of the page, for example the product name, the currency, or a heading.",
      })
    )
  ),
});

type ReadInput = typeof ReadPageInput.Type;

const decodeReadUrl = Schema.decodeUnknownOption(
  Schema.Struct({ url: Schema.String })
);

const sourceHostOf = (input: ReadInput, output: unknown) =>
  Option.match(decodeReadUrl(output), {
    onNone: () => pageHostOf(input.url),
    onSome: ({ url }) =>
      pageHostOf(unmarkUntrustedContent(url).trim()) || pageHostOf(input.url),
  });

export const readPageResultSources = resultSources({
  toolName: readPageToolName,
  inputSchema: ReadPageInput,
  sourcesOf: (input, output) => [
    pageDestinationOf(sourceHostOf(input, output)),
  ],
});

export interface ReadPageToolServices extends Omit<
  RecordedToolServices,
  "eventId"
> {
  readonly pageReader: PageReader["Service"];
  readonly recordToolCost: RecordToolCost;
  readonly journal: Journal["Service"];
  readonly behavior: Pick<
    BehaviorConfig,
    | "pageReadMaxCharacters"
    | "pageReadTimeoutMillis"
    | "pageNavigationTimeoutMillis"
    | "browserRunHourCostUsd"
  >;
}

const pageReadFailureOf = (
  outcome: Exclude<PageReadOutcome, { readonly _tag: "Read" }>
) =>
  new ToolFailed({
    message:
      outcome._tag === "Failed" && outcome.reason === "blocked"
        ? pageReadBlockedMessage
        : pageReadFailedMessage,
  });

const scriptPageReadOf = (
  outcome: PageReadOutcome,
  request: ShownPageRequest
): ToolReadResult => {
  switch (outcome._tag) {
    case "Read": {
      const { markdown, finalUrl } = outcome.page;
      return readResultOfData({
        url: finalUrl,
        ...shownPageTextOf(markdown, request),
      });
    }
    case "Empty": {
      return { status: "failed", kind: "empty" };
    }
    case "Failed": {
      return { status: "failed", kind: outcome.reason };
    }
    default: {
      return outcome satisfies never;
    }
  }
};

const keepScriptPageRead = (
  scriptRead: ScriptReadSink | undefined,
  outcome: PageReadOutcome,
  request: ShownPageRequest
) => Effect.sync(() => scriptRead?.keep(scriptPageReadOf(outcome, request)));

export type UrlNotFound = "AskOwner" | "Deny";

export const readPageTool = (
  {
    pageReader,
    recordToolCost,
    journal,
    behavior,
    progress,
    redactor,
  }: ReadPageToolServices,
  eventId: string,
  urlNotFound: UrlNotFound = "AskOwner"
) =>
  recordedTool<ReadInput, ReadPageOutput, ToolFailed>(
    { eventId, progress, redactor },
    {
      name: readPageToolName,
      ability: {
        group: "Web",
        hint: "Read a web page when a search result or a link from the Owner is not enough to answer.",
      },
      description:
        "Read one web page and get its text as Markdown, cut at a fixed length, with the final URL. When the result is truncated and the fact is not in it, read the page again with find: the result then has the first part of the page in markdown, and in excerpts the text around the matches in the rest of the page. matchesNotShown counts the matches that did not fit. Give a URL exactly as the Owner wrote it or as a search_web or read_page result gave it, and never add to it or change it. When your answer uses the page, name its URL as the source.",
      inputSchema: ReadPageInput,
      callClass: "Read",
      outsideDestinationsOf: ({ url }) => [pageDestinationOf(pageHostOf(url))],
      readUrlOf: ({ url }) => ({
        url,
        asksWhenNotFound: urlNotFound === "AskOwner",
      }),
      resolve: (input) => Effect.succeed(input),
      change: changingNothing,
      approvalSummary: ({ url }) => pageReadSummaryOf(url),
      hasExternalEffect: true as const,
      failureMessage: pageReadFailedMessage,
      work: ({ url, find }, { scriptRead }) =>
        readPageOutcome(pageReader, behavior, url).pipe(
          Effect.tap((outcome) =>
            browserMillisOf(outcome) === undefined
              ? Effect.void
              : recordToolCost({
                  task: "page_read",
                  eventId,
                  costUsd: browserCostUsdOf(outcome, behavior),
                })
          ),
          Effect.tap((outcome) =>
            journalPageRead(journal, { eventId, url }, outcome)
          ),
          Effect.tap((outcome) =>
            keepScriptPageRead(scriptRead, outcome, {
              maxCharacters: behavior.pageReadMaxCharacters,
              find,
            })
          ),
          Effect.flatMap((outcome) =>
            outcome._tag === "Read"
              ? Effect.succeed(
                  readPageOutputOf(outcome.page, {
                    maxCharacters: behavior.pageReadMaxCharacters,
                    find,
                  })
                )
              : Effect.fail(pageReadFailureOf(outcome))
          )
        ),
    }
  );
