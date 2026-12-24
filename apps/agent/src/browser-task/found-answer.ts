import type { BrowserLook } from "../browser/browser-look.ts";
import type { BrowserTaskGoal } from "./browser-task-prompt.ts";
import type { BrowserTaskEnd } from "./browser-task-result.ts";
import { numbersNotIn, quotesNotUsableIn } from "./page-quotes.ts";
import { withoutNumberMarks } from "./page-view.ts";

type FoundAnswer = Pick<
  Extract<BrowserTaskEnd, { readonly outcome: "found" }>,
  "quotes" | "answer"
>;

export const refusalOfFound = (
  { goal, currentTime, pictures }: BrowserTaskGoal,
  look: BrowserLook,
  { quotes, answer = "", show }: FoundAnswer & { readonly show?: string }
) => {
  if (quotes.length === 0) {
    if (pictures === "none") {
      return "found needs exact quotes from the page.";
    }
    return show !== undefined && answer.trim() === ""
      ? undefined
      : "found needs exact quotes from the page. Only when a picture of the page is the whole answer, give show, no quotes, and no answer.";
  }
  const notUsable = quotesNotUsableIn(look, quotes);
  if (notUsable.length > 0) {
    return `these quotes are not in the page as it is now, or they are crossed out or disabled: ${JSON.stringify(notUsable)}`;
  }
  const unknownNumbers = numbersNotIn(look, answer, [
    look.url,
    goal,
    currentTime,
  ]);
  return unknownNumbers.length === 0
    ? undefined
    : `these numbers of the answer are not in the page as it is now, or they are crossed out or disabled: ${unknownNumbers.join(", ")}`;
};

export const quotesWithoutMarks = (
  look: BrowserLook,
  quotes: readonly string[]
) =>
  quotes.map((quote) =>
    quotesNotUsableIn(look, [quote]).length === 0
      ? quote
      : withoutNumberMarks(quote)
  );
