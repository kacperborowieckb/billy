import { Effect } from "effect";

import type { BackgroundJobs } from "../background-job/background-jobs.ts";
import type { NewestWords } from "../background-job/job-steering.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import { formsOfReport } from "../prepared-form/prepared-form.ts";
import type {
  FormReport,
  PreparedForm,
} from "../prepared-form/prepared-form.ts";
import { textFoundInWords } from "../routine/owner-words.ts";
import { maxWebSearchQueryCharacters } from "../web-search/web-search.ts";
import type { TaskInput } from "./browser-task-input.ts";
import { holdsContactValue } from "./contact-values.ts";

export const noFormToChangeMessage =
  "This job has no ready form with the number that you gave as changes. Leave changes out, and give the page to start from. No site was opened.";

const planOfForm = ({ facts }: PreparedForm) =>
  facts.map(({ quote }) => quote).join("; ");

export const planOfReport = (report: FormReport) =>
  formsOfReport(report)
    .map(planOfForm)
    .filter((plan) => plan !== "")
    .join("\nor: ");

const startOfForm = ({ path, url }: PreparedForm) =>
  path.find((step) => step._tag === "Open")?.url ?? url;

const isGoalForABrowser = (words: string) =>
  words.trim() !== "" &&
  words.length <= maxWebSearchQueryCharacters &&
  !holdsContactValue(words);

interface WordsOfOwner {
  readonly ownerWords: string;
  readonly newestWords: NewestWords;
}

const changedFormOf = (
  { form, goal }: TaskInput,
  { ownerWords, newestWords }: WordsOfOwner
) =>
  form === undefined || textFoundInWords(goal, ownerWords)
    ? form?.changes
    : (form.changes ?? newestWords.formWithoutThem);

export const withChangeOfOwner = (
  input: TaskInput,
  words: WordsOfOwner
): TaskInput => {
  const changes = changedFormOf(input, words);
  return changes === undefined || !isGoalForABrowser(words.newestWords.text)
    ? input
    : {
        ...input,
        goal: words.newestWords.text,
        form: { ...input.form, changes },
      };
};

export const withFormToChange = Effect.fnUntraced(function* withFormToChange(
  { forms }: Pick<BackgroundJobs["Service"], "forms">,
  jobId: string,
  input: TaskInput
) {
  const number = input.form?.changes;
  if (number === undefined) {
    return { input };
  }
  const stored = (yield* forms.ofJob(jobId).pipe(Effect.orDie)).find(
    ({ formNumber }) => formNumber === number
  );
  const [first] = stored === undefined ? [] : formsOfReport(stored.report);
  if (stored === undefined || first === undefined) {
    return yield* new ToolFailed({ message: noFormToChangeMessage });
  }
  const preparedForms = formsOfReport(stored.report);
  const startUrl = input.startUrl ?? startOfForm(first);
  return {
    input: { ...input, startUrl },
    change: {
      lastPlan: planOfReport(stored.report),
      formsOnOpenPage: preparedForms.filter(
        (form) => startOfForm(form) === startUrl
      ),
    },
  };
});
