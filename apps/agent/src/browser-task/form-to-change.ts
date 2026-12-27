import { Effect } from "effect";

import type { BackgroundJobs } from "../background-job/background-jobs.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import { formsOfReport } from "../prepared-form/prepared-form.ts";
import type {
  FormReport,
  PreparedForm,
} from "../prepared-form/prepared-form.ts";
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

export const withGoalOfChange = (
  input: TaskInput,
  newestWords: string
): TaskInput =>
  input.form?.changes === undefined || !isGoalForABrowser(newestWords)
    ? input
    : { ...input, goal: newestWords };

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
  return {
    input: { ...input, startUrl: input.startUrl ?? startOfForm(first) },
    lastPlan: planOfReport(stored.report),
  };
});
