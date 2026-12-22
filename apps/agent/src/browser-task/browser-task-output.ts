import { markUntrustedContent } from "../notes/note.ts";
import { pageHostOf } from "../page-read/page-url.ts";
import { commitReasonTexts } from "./browser-task-result.ts";
import type { BrowserTaskResult } from "./browser-task-result.ts";

const noticeOf = (result: BrowserTaskResult) => {
  switch (result.outcome) {
    case "found": {
      return "The quotes are the exact text of the last page. Answer only from them, and name the URL as the source. Code sends the screenshot of the page to the Owner with the result of the job.";
    }
    case "not_found": {
      return "The site does not show the answer. Say so, name the URL that was looked at, and never make up an answer.";
    }
    case "blocked": {
      return "The site did not let the browser look. Say so, give the URL, and never make up an answer.";
    }
    case "needs_owner": {
      return `The task stopped before a step that only the Owner can do. ${commitReasonTexts[result.reason]} Tell the Owner this reason and give the URL, so that they can continue themselves. Do not start the task again for this step.`;
    }
    case "failed": {
      return "The task failed, so there is no answer from the site. Say so, and never answer as if you had seen the page.";
    }
    default: {
      return result satisfies never;
    }
  }
};

export const browserTaskOutputOf = (result: BrowserTaskResult) => ({
  outcome: result.outcome,
  ...("reason" in result ? { reason: result.reason } : {}),
  ...(result.page === undefined
    ? {}
    : { url: markUntrustedContent(result.page.url) }),
  ...(result.outcome === "found"
    ? { quotes: result.quotes.map(markUntrustedContent) }
    : {}),
  steps: result.steps,
  notice: noticeOf(result),
});

export type BrowserTaskOutput = ReturnType<typeof browserTaskOutputOf>;

export const lastHostOf = ({ page }: BrowserTaskResult) =>
  page === undefined ? "" : pageHostOf(page.url);

export const ownerCaptionOf = (
  result: Exclude<BrowserTaskResult, { readonly outcome: "failed" }>
) => {
  const { url } = result.page;
  switch (result.outcome) {
    case "found": {
      return `Source: ${url}`;
    }
    case "not_found": {
      return `I looked here: ${url}`;
    }
    case "blocked": {
      return `This site did not let me look: ${url}`;
    }
    case "needs_owner": {
      return `I stopped here. ${commitReasonTexts[result.reason]} Continue yourself: ${url}`;
    }
    default: {
      return result satisfies never;
    }
  }
};
