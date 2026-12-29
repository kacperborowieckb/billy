import type { TakenPicture } from "../background-job/taken-pictures.ts";
import { shownCaptionOf } from "../background-job/taken-pictures.ts";
import {
  completeFormDetailsToolName,
  offerFormToolName,
} from "../form-send/form-tool-names.ts";
import { markUntrustedContent } from "../notes/note.ts";
import { pageHostOf } from "../page-read/page-url.ts";
import type { FormFact, FormReport } from "../prepared-form/prepared-form.ts";
import {
  blockReasonTexts,
  commitReasonTexts,
  failureReasonTexts,
  mayHoldSiteText,
} from "./browser-task-result.ts";
import type { BrowserTaskResult } from "./browser-task-result.ts";

const pictureAnswerNotice =
  "The pictures are the whole answer. You did not see them, so say nothing about what the pages show beyond their comments.";

const notFoundNotice =
  "The site does not show the answer. Say so, name the URL that was looked at, and never make up an answer.";

const quotesNotice =
  "The quotes are the exact text of the last page, and the answer says which of them belong together. Write the result only from them, and name the URL as the source. The site can have more results than the last page showed, so never say that there are no others.";

const readyFormNotice = (form: number) =>
  `The form ${form} is ready, and nothing is sent. Call ${offerFormToolName} with form ${form} now: code writes the card, and one tap of the Owner sends the form. When it says that a detail is missing, complete the details with ${completeFormDetailsToolName}. When it says that code can make no card, the full result of the job is [{"form": ${form}}]: code then gives the Owner the facts and the link. Do not start this task again.`;

const formNotice = (form: number) =>
  `Code wrote the message about this for the Owner: it gives the facts, what is left to do, and the link. The Owner reads it word for word, so a text of yours about the form only repeats it. When the job is only about the form, the full result of the job is [{"form": ${form}}]. Nothing is sent and nothing is booked. Do not start this task again.`;

const factsOf = (facts: readonly FormFact[]) =>
  facts.map(({ kind, quote }) => ({
    kind,
    quote: markUntrustedContent(quote),
  }));

const formOutputOf = (result: BrowserTaskResult) => {
  if (result.outcome === "prepared") {
    return { preparedForms: result.forms.map(({ facts }) => factsOf(facts)) };
  }
  return "ready" in result && result.ready !== undefined
    ? { ready: factsOf(result.ready) }
    : {};
};

const noticeOf = (result: BrowserTaskResult) => {
  switch (result.outcome) {
    case "found": {
      return result.quotes.length === 0 ? pictureAnswerNotice : quotesNotice;
    }
    case "not_found": {
      return result.closest.length === 0 && result.answer === undefined
        ? notFoundNotice
        : `${notFoundNotice} The quotes and the answer say why, and what the site has that comes closest. Tell the Owner what of it can help them.`;
    }
    case "blocked": {
      return `Billy could not look at the site. ${blockReasonTexts[result.reason]} Tell the Owner this reason and give the URL, so that they can continue themselves. Do not look at this site again with this or another tool, and never make up an answer.`;
    }
    case "needs_owner": {
      return `The task stopped before a step that only the Owner can do. ${commitReasonTexts[result.reason]} Tell the Owner this reason and give the URL, so that they can continue themselves. Do not start the task again for this step.`;
    }
    case "prepared": {
      return "The form is ready for the Owner, and nothing is sent.";
    }
    case "failed": {
      return `The task failed, so there is no answer from the site. ${failureReasonTexts[result.reason]} Tell the Owner this reason${result.page === undefined ? "" : " and give the URL, so that they can continue themselves"}. Never answer as if you had seen the page.`;
    }
    default: {
      return result satisfies never;
    }
  }
};

export interface KeptFormOfTask {
  readonly number: number;
  readonly maySendForms: boolean;
}

const noticeFor = (
  result: BrowserTaskResult,
  form: KeptFormOfTask | undefined
) => {
  if (form === undefined) {
    return noticeOf(result);
  }
  return result.outcome === "prepared" && form.maySendForms
    ? readyFormNotice(form.number)
    : formNotice(form.number);
};

const pageTextOf = (result: BrowserTaskResult, text: string) =>
  mayHoldSiteText(result) ? markUntrustedContent(text) : text;

export const browserTaskOutputOf = (
  result: BrowserTaskResult,
  pictures: readonly TakenPicture[],
  form?: KeptFormOfTask
) => ({
  outcome: result.outcome,
  ...("reason" in result ? { reason: result.reason } : {}),
  ...(result.page === undefined
    ? {}
    : { url: pageTextOf(result, result.page.url) }),
  ...(result.outcome === "found"
    ? {
        ...(result.answer === undefined
          ? {}
          : { answer: markUntrustedContent(result.answer) }),
        quotes: result.quotes.map(markUntrustedContent),
      }
    : {}),
  ...(result.outcome === "not_found" && result.closest.length > 0
    ? { quotes: result.closest.map(markUntrustedContent) }
    : {}),
  ...(result.outcome === "not_found" && result.answer !== undefined
    ? { answer: markUntrustedContent(result.answer) }
    : {}),
  ...(pictures.length === 0
    ? {}
    : {
        pictures: pictures.map((picture) => ({
          picture: picture.pictureNumber,
          caption: shownCaptionOf(picture),
        })),
      }),
  ...formOutputOf(result),
  ...(form === undefined ? {} : { form: form.number }),
  steps: result.steps,
  notice: noticeFor(result, form),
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
      return `Source: ${url}`;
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
    case "prepared": {
      return url;
    }
    default: {
      return result satisfies never;
    }
  }
};

export const formReportOf = (
  result: BrowserTaskResult
): FormReport | undefined => {
  switch (result.outcome) {
    case "prepared": {
      return { _tag: "Prepared", forms: result.forms };
    }
    case "blocked":
    case "needs_owner": {
      const { page, reason, ready = [] } = result;
      return {
        _tag: "Stopped",
        url: page.url,
        host: pageHostOf(page.url),
        reason,
        ready,
      };
    }
    case "found":
    case "not_found":
    case "failed": {
      return undefined;
    }
    default: {
      return result satisfies never;
    }
  }
};
