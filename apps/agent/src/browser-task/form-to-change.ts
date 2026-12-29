import { Effect, Option } from "effect";

import { isFoundAmong, urlsInText } from "../approval/found-urls.ts";
import type { BackgroundJobs } from "../background-job/background-jobs.ts";
import type { NewestWords } from "../background-job/job-steering.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import { pageAddressOf, pageHostOf } from "../page-read/page-url.ts";
import { formsOfReport } from "../prepared-form/prepared-form.ts";
import type {
  FormReport,
  PreparedForm,
} from "../prepared-form/prepared-form.ts";
import { textFoundInWords } from "../routine/owner-words.ts";
import type { PrivateQueryRefusalOf } from "../web-search/private-query-refusal.ts";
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

const siteOf = (url: string) => pageHostOf(url).replace(/^www\./u, "");

const isAtSiteOfForm = (startUrl: string, form: PreparedForm) =>
  [startOfForm(form), form.url].map(siteOf).includes(siteOf(startUrl));

const startOfChange = (
  startUrl: string | undefined,
  form: PreparedForm,
  newestWords: string
) =>
  startUrl === undefined ||
  (isAtSiteOfForm(startUrl, form) &&
    !isFoundAmong(startUrl, urlsInText(newestWords)))
    ? startOfForm(form)
    : startUrl;

const isGoalForABrowser = (
  words: string,
  privateQueryRefusalOf: PrivateQueryRefusalOf
) =>
  words.trim() !== "" &&
  words.length <= maxWebSearchQueryCharacters &&
  !holdsContactValue(words) &&
  Option.isNone(privateQueryRefusalOf(words));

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
  words: WordsOfOwner,
  privateQueryRefusalOf: PrivateQueryRefusalOf = Option.none
): TaskInput => {
  const changes = changedFormOf(input, words);
  return changes === undefined ||
    !isGoalForABrowser(words.newestWords.text, privateQueryRefusalOf)
    ? input
    : {
        ...input,
        goal: words.newestWords.text,
        form: { ...input.form, changes },
      };
};

interface FormErrandWords extends Pick<WordsOfOwner, "newestWords"> {
  readonly jobId: string;
}

export const withFormToChange = Effect.fnUntraced(function* withFormToChange(
  { forms }: Pick<BackgroundJobs["Service"], "forms">,
  { jobId, newestWords }: FormErrandWords,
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
  const startUrl = startOfChange(input.startUrl, first, newestWords.text);
  return {
    input: { ...input, startUrl },
    change: {
      lastPlan: planOfReport(stored.report),
      formsOnOpenPage: preparedForms.filter(
        (form) => pageAddressOf(startOfForm(form)) === pageAddressOf(startUrl)
      ),
    },
  };
});
