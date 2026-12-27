import { outcomeOfForm, settledFormWordsOf } from "../form-send/form-lines.ts";
import type { JobForm } from "./job-forms.ts";
import { finishJobToolName } from "./job-turn-tools.ts";
import type { FinishedJob } from "./job-turn-tools.ts";

type Written = Pick<FinishedJob, "result">;

const hasText = ({ result }: Written) =>
  typeof result === "string" || result.some((item) => "text" in item);

const statesBeside = (finished: Written, forms: readonly JobForm[]) => {
  const states = hasText(finished) ? settledFormWordsOf(forms) : [];
  return states.length === 0
    ? undefined
    : states
        .map((words) => `${words.charAt(0).toUpperCase()}${words.slice(1)}.`)
        .join("\n");
};

export const settledFormsAfterText = (
  finished: Written,
  forms: readonly JobForm[]
) =>
  statesBeside(
    finished,
    forms.filter((form) => outcomeOfForm(form) !== "confirmed")
  );

export const refusalOfFirstTextBesideForms = () => {
  let wasRefused = false;
  return (finished: Written, forms: readonly JobForm[]): string | undefined => {
    const states = statesBeside(finished, forms);
    if (states === undefined || wasRefused) {
      return undefined;
    }
    wasRefused = true;
    return `${states} The notepad is older than this. The Owner has the message of code about it, so a text of yours about the form is wrong or says it twice. Call ${finishJobToolName} again: with only the next step or the other thing that you have for the Owner, and no word about what happened with the form. When you have nothing else for them, give only the form in the result.`;
  };
};
