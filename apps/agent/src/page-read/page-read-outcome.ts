import { Effect } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import type { JournalRecord } from "../journal/journal-record.ts";
import type { Journal } from "../journal/journal.ts";
import type { PageReadFailureReason } from "../personal-agent/storage-values.ts";
import type { PageReader, ReadPage } from "./page-reader.ts";
import { pageAddressOf, pageHostOf } from "./page-url.ts";
import { isEmptyPage } from "./read-page-output.ts";
import { withImagesAsAltText } from "./short-markdown.ts";

export type PageReadOutcome =
  | { readonly _tag: "Read"; readonly page: ReadPage }
  | { readonly _tag: "Empty"; readonly browserMillis: number | undefined }
  | {
      readonly _tag: "Failed";
      readonly reason: PageReadFailureReason;
      readonly browserMillis: number | undefined;
    };

export type PageReadTimeouts = Pick<
  BehaviorConfig,
  "pageReadTimeoutMillis" | "pageNavigationTimeoutMillis"
>;

export const readPageOutcome = (
  pageReader: PageReader["Service"],
  timeouts: PageReadTimeouts,
  url: string
): Effect.Effect<PageReadOutcome> =>
  pageReader
    .read({
      url: pageAddressOf(url),
      timeoutMillis: timeouts.pageReadTimeoutMillis,
      navigationTimeoutMillis: timeouts.pageNavigationTimeoutMillis,
    })
    .pipe(
      Effect.map((page) => ({
        ...page,
        markdown: withImagesAsAltText(page.markdown),
      })),
      Effect.match({
        onFailure: ({ reason, browserMillis }): PageReadOutcome => ({
          _tag: "Failed",
          reason,
          browserMillis,
        }),
        onSuccess: (page): PageReadOutcome =>
          isEmptyPage(page)
            ? { _tag: "Empty", browserMillis: page.browserMillis }
            : { _tag: "Read", page },
      })
    );

export const browserMillisOf = (outcome: PageReadOutcome) =>
  outcome._tag === "Read" ? outcome.page.browserMillis : outcome.browserMillis;

const millisPerHour = 3_600_000;

export const browserRunCostUsdOf = (
  browserMillis: number,
  { browserRunHourCostUsd }: Pick<BehaviorConfig, "browserRunHourCostUsd">
) => (browserMillis / millisPerHour) * browserRunHourCostUsd;

export const browserCostUsdOf = (
  outcome: PageReadOutcome,
  behavior: Pick<BehaviorConfig, "browserRunHourCostUsd">
) => browserRunCostUsdOf(browserMillisOf(outcome) ?? 0, behavior);

type PageReadRecord = Extract<JournalRecord, { readonly _tag: "PageRead" }>;

const recordedOutcomeOf = (
  outcome: PageReadOutcome
): Pick<PageReadRecord, "status" | "reason" | "characterCount"> => {
  switch (outcome._tag) {
    case "Read": {
      return { status: "ok", characterCount: outcome.page.markdown.length };
    }
    case "Empty": {
      return { status: "empty", characterCount: 0 };
    }
    case "Failed": {
      return { status: "failed", reason: outcome.reason, characterCount: 0 };
    }
    default: {
      return outcome satisfies never;
    }
  }
};

export const journalPageRead = (
  journal: Journal["Service"],
  { eventId, url }: { readonly eventId: string; readonly url: string },
  outcome: PageReadOutcome
) =>
  journal
    .append({
      _tag: "PageRead",
      eventId,
      host: pageHostOf(url),
      ...recordedOutcomeOf(outcome),
    })
    .pipe(
      Effect.catchCause((cause) =>
        Effect.logError("The page read was not journaled", cause)
      )
    );
