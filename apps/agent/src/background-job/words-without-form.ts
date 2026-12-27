import { runBrowserTaskToolName } from "../browser-task/browser-task-names.ts";
import { offerFormToolName } from "../form-send/form-tool-names.ts";
import type { JobForm } from "./job-forms.ts";
import { lastReadyFormOf } from "./job-forms.ts";
import type { NewestWords } from "./job-steering.ts";
import { finishJobToolName } from "./job-turn-tools.ts";
import type { FinishedJob } from "./job-turn-tools.ts";
import { hasText } from "./text-beside-settled-form.ts";

const isWithdrawn = (forms: readonly JobForm[], number: number) =>
  forms.some(
    ({ formNumber, sendOutcome }) =>
      formNumber === number && sendOutcome === "withdrawn"
  );

const formThatWordsWithdrew = (
  { formWithoutThem }: NewestWords,
  forms: readonly JobForm[]
) =>
  formWithoutThem !== undefined &&
  lastReadyFormOf(forms)?.formNumber === formWithoutThem &&
  isWithdrawn(forms, formWithoutThem)
    ? formWithoutThem
    : undefined;

export const refusalOfFirstFinishBeforeNewForm = (words: NewestWords) => {
  let wasRefused = false;
  return (
    finished: Pick<FinishedJob, "result">,
    forms: readonly JobForm[]
  ): string | undefined => {
    const form = formThatWordsWithdrew(words, forms);
    if (form === undefined || wasRefused || !hasText(finished)) {
      return undefined;
    }
    wasRefused = true;
    return `The job did not end. The Owner sent new words, and no form holds them yet: ${JSON.stringify(words.text)}. They withdrew the card of form ${form}, so the Owner has no card to tap. When the words change the wish, call ${runBrowserTaskToolName} with ${form} as form.changes, and then ${offerFormToolName} with the new form. When form ${form} still fits the words, call ${offerFormToolName} with ${form}. When the Owner no longer wants it, call ${finishJobToolName} with only form ${form} in the result. Only when you already looked after these words and nothing fits, or when the words are about something else, call ${finishJobToolName} again, and do not tell the Owner to tap a card.`;
  };
};
