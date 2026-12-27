import type { BrowserLook } from "../browser/browser-look.ts";
import type { BrowserTaskGoal } from "./browser-task-prompt.ts";
import type { BrowserTaskEnd } from "./browser-task-result.ts";
import { numbersNotIn, quotesNotUsableIn } from "./page-quotes.ts";
import { withoutNumberMarks } from "./page-view.ts";

type FoundAnswer = Pick<
  Extract<BrowserTaskEnd, { readonly outcome: "found" }>,
  "quotes" | "answer"
>;

const picturesAnswerHint =
  "The person has the pictures that you showed. When the answer is on more than one page, those pictures are the answer: finish with found, with no quotes and no answer.";

const unknownNumbersOf = (
  { goal, currentTime }: BrowserTaskGoal,
  look: BrowserLook,
  answer: string
) => numbersNotIn(look, answer, [look.url, goal, currentTime]);

const wrongWordsOf = (
  task: BrowserTaskGoal,
  look: BrowserLook,
  { quotes, answer = "" }: FoundAnswer
) => {
  if (quotes.length === 0) {
    return "found needs exact quotes from the page.";
  }
  const notUsable = quotesNotUsableIn(look, quotes);
  if (notUsable.length > 0) {
    return `these quotes are not in the page as it is now, or they are crossed out or disabled: ${JSON.stringify(notUsable)}`;
  }
  const unknownNumbers = unknownNumbersOf(task, look, answer);
  return unknownNumbers.length === 0
    ? undefined
    : `these numbers of the answer are not in the page as it is now, or they are crossed out or disabled: ${unknownNumbers.join(", ")}`;
};

export const refusalOfFound = (
  task: BrowserTaskGoal,
  look: BrowserLook,
  { hasPicture, ...found }: FoundAnswer & { readonly hasPicture: boolean }
) => {
  if (hasPicture && found.quotes.length === 0) {
    return;
  }
  const refusal = wrongWordsOf(task, look, found);
  return refusal !== undefined && hasPicture
    ? `${refusal} ${picturesAnswerHint}`
    : refusal;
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

export const closestAnswerOf = (
  task: BrowserTaskGoal,
  look: BrowserLook,
  { quotes, answer = "" }: FoundAnswer
) => ({
  closest: quotesWithoutMarks(look, quotes).filter(
    (quote) => quotesNotUsableIn(look, [quote]).length === 0
  ),
  ...(answer === "" || unknownNumbersOf(task, look, answer).length > 0
    ? {}
    : { answer }),
});
