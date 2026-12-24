import type { TakenPicture } from "../background-job/taken-pictures.ts";
import { markUntrustedContent } from "../notes/note.ts";
import { pageHostOf } from "../page-read/page-url.ts";
import {
  blockReasonTexts,
  commitReasonTexts,
  failureReasonTexts,
} from "./browser-task-result.ts";
import type { BrowserTaskResult } from "./browser-task-result.ts";

const pictureAnswerNotice =
  "A picture of the page is the whole answer. You did not see the picture, so say nothing about what the page shows beyond its comment.";

const quotesNotice =
  "The quotes are the exact text of the last page, and the answer says which of them belong together. Write the result only from them, and name the URL as the source. The site can have more results than the last page showed, so never say that there are no others.";

const noticeOf = (result: BrowserTaskResult) => {
  switch (result.outcome) {
    case "found": {
      return result.quotes.length === 0 ? pictureAnswerNotice : quotesNotice;
    }
    case "not_found": {
      return "The site does not show the answer. Say so, name the URL that was looked at, and never make up an answer.";
    }
    case "blocked": {
      return `Billy could not look at the site. ${blockReasonTexts[result.reason]} Tell the Owner this reason and give the URL, so that they can continue themselves. Do not look at this site again with this or another tool, and never make up an answer.`;
    }
    case "needs_owner": {
      return `The task stopped before a step that only the Owner can do. ${commitReasonTexts[result.reason]} Tell the Owner this reason and give the URL, so that they can continue themselves. Do not start the task again for this step.`;
    }
    case "failed": {
      return `The task failed, so there is no answer from the site. ${failureReasonTexts[result.reason]} Tell the Owner this reason${result.page === undefined ? "" : " and give the URL, so that they can continue themselves"}. Never answer as if you had seen the page.`;
    }
    default: {
      return result satisfies never;
    }
  }
};

export const browserTaskOutputOf = (
  result: BrowserTaskResult,
  pictures: readonly TakenPicture[]
) => ({
  outcome: result.outcome,
  ...("reason" in result ? { reason: result.reason } : {}),
  ...(result.page === undefined
    ? {}
    : { url: markUntrustedContent(result.page.url) }),
  ...(result.outcome === "found"
    ? {
        ...(result.answer === undefined
          ? {}
          : { answer: markUntrustedContent(result.answer) }),
        quotes: result.quotes.map(markUntrustedContent),
      }
    : {}),
  ...(pictures.length === 0
    ? {}
    : {
        pictures: pictures.map(({ pictureNumber, caption }) => ({
          picture: pictureNumber,
          caption: markUntrustedContent(caption),
        })),
      }),
  steps: result.steps,
  notice: noticeOf(result),
});

export type BrowserTaskOutput = ReturnType<typeof browserTaskOutputOf>;

export const lastHostOf = ({ page }: BrowserTaskResult) =>
  page === undefined ? "" : pageHostOf(page.url);

export const ownerCaptionOf = (
  result: Exclude<BrowserTaskResult, { readonly outcome: "failed" }>
) => {
  const { url, comment } = result.page;
  switch (result.outcome) {
    case "found": {
      return comment === undefined ? `Source: ${url}` : `${comment}\n${url}`;
    }
    case "not_found": {
      return comment === undefined
        ? `I looked here: ${url}`
        : `${comment}\n${url}`;
    }
    case "blocked": {
      return `I could not look here. ${blockReasonTexts[result.reason]} Continue yourself: ${url}`;
    }
    case "needs_owner": {
      return `I stopped here. ${commitReasonTexts[result.reason]} Continue yourself: ${url}`;
    }
    default: {
      return result satisfies never;
    }
  }
};
