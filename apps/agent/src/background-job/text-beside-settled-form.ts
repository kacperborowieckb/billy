import { settledFormWordsOf } from "../form-send/form-lines.ts";
import type { JobForm } from "./job-forms.ts";
import { finishJobToolName } from "./job-turn-tools.ts";
import type { FinishedJob } from "./job-turn-tools.ts";

type Written = Pick<FinishedJob, "result">;

const hasText = ({ result }: Written) =>
  typeof result === "string" || result.some((item) => "text" in item);

export const settledFormsAfterText = (
  finished: Written,
  forms: readonly JobForm[]
) => {
  const states = hasText(finished) ? settledFormWordsOf(forms) : [];
  return states.length === 0
    ? undefined
    : states
        .map((words) => `${words.charAt(0).toUpperCase()}${words.slice(1)}.`)
        .join("\n");
};

export const refusalOfFirstTextBesideForms = () => {
  let wasRefused = false;
  return (finished: Written, forms: readonly JobForm[]): string | undefined => {
    const states = settledFormsAfterText(finished, forms);
    if (states === undefined || wasRefused) {
      return undefined;
    }
    wasRefused = true;
    return `${states} The notepad is older than this. The Owner has the message of code about it, so a text of yours about the form is wrong or says it twice. When the job is only about the form, call ${finishJobToolName} again with only the form in the result. When you have a next step or something else for the Owner, write only that.`;
  };
};
