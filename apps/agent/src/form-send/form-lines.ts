import type { JobForm } from "../background-job/job-forms.ts";
import { finishJobToolName } from "../background-job/job-turn-tools.ts";
import type { FormReport } from "../prepared-form/prepared-form.ts";
import type { SendOutcomeName } from "./send-outcome.ts";
import { outcomeWords } from "./send-texts.ts";

const hostOfReport = (report: FormReport) =>
  report._tag === "Prepared" ? (report.forms[0]?.host ?? "") : report.host;

type SettledForm = Pick<
  JobForm,
  "formNumber" | "report" | "sendOutcome" | "sendStartedAt"
>;

export const outcomeOfForm = ({
  sendOutcome,
  sendStartedAt,
}: Pick<SettledForm, "sendOutcome" | "sendStartedAt">):
  | SendOutcomeName
  | undefined =>
  sendOutcome ?? (sendStartedAt === null ? undefined : "unconfirmed");

export const isSettledForm = (form: SettledForm) =>
  outcomeOfForm(form) !== undefined;

export const settledFormWordsOf = (forms: readonly SettledForm[]) =>
  forms.flatMap((form) => {
    const outcome = outcomeOfForm(form);
    return outcome === undefined
      ? []
      : [`the form at ${hostOfReport(form.report)}: ${outcomeWords[outcome]}`];
  });

const stateLineOf = (form: SettledForm) => {
  const { formNumber, report } = form;
  const outcome = outcomeOfForm(form);
  if (outcome === undefined) {
    return `- form ${formNumber}: ${report._tag === "Prepared" ? "ready, not sent" : "stopped before the last step"}`;
  }
  return `- form ${formNumber}: ${outcomeWords[outcome]}. Code told the Owner.`;
};

export const formLinesOf = (forms: readonly SettledForm[]) => [
  ...(forms.length === 0
    ? []
    : ["Forms of this job:", ...forms.map(stateLineOf)]),
  ...(forms.some(isSettledForm)
    ? [
        `The Owner has the message about each form that code told about. Say nothing about it again. When nothing else is left to do, end with ${finishJobToolName} and place only that form: code then sends no message.`,
      ]
    : []),
];
