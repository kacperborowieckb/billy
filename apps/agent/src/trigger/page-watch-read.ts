import { Effect } from "effect";

import { maxReadResultCharacters } from "../code-mode/script-runner.ts";
import type { ServiceReadResult } from "../code-mode/script-runner.ts";
import { readPageOutcome } from "../page-read/page-read-outcome.ts";
import type {
  PageReadOutcome,
  PageReadTimeouts,
} from "../page-read/page-read-outcome.ts";
import type { PageReader } from "../page-read/page-reader.ts";
import type { CheckFailureKind } from "./trigger-failure.ts";
import type { PageWatchRead } from "./trigger-read.ts";

export type PageWatchOutcome =
  | {
      readonly _tag: "Read";
      readonly result: ServiceReadResult;
      readonly page: PageReadOutcome;
    }
  | {
      readonly _tag: "Unread";
      readonly failureKind: CheckFailureKind;
      readonly page: PageReadOutcome;
    };

const watchOutcomeOf = (page: PageReadOutcome): PageWatchOutcome => {
  if (page._tag !== "Read") {
    return { _tag: "Unread", failureKind: "page_unread", page };
  }
  const { markdown } = page.page;
  return markdown.length > maxReadResultCharacters
    ? { _tag: "Unread", failureKind: "result_too_large", page }
    : { _tag: "Read", result: { text: markdown, data: null }, page };
};

export const readWatchedPage = (
  pageReader: PageReader["Service"],
  timeouts: PageReadTimeouts,
  { url }: PageWatchRead
) =>
  readPageOutcome(pageReader, timeouts, url).pipe(Effect.map(watchOutcomeOf));

export const pageUnreadTextOf = (page: PageReadOutcome) => {
  switch (page._tag) {
    case "Failed": {
      return `The page could not be read (${page.reason}).`;
    }
    case "Empty": {
      return "The page was empty.";
    }
    case "Read": {
      return `The page is longer than ${maxReadResultCharacters} characters.`;
    }
    default: {
      return page satisfies never;
    }
  }
};
