import type { JobForm } from "../background-job/job-forms.ts";
import {
  finishJobToolName,
  keepWorkingToolName,
} from "../background-job/job-turn-tools.ts";
import { planOfReport } from "../browser-task/form-to-change.ts";
import { markUntrustedContent } from "../notes/note.ts";
import type { FormReport } from "../prepared-form/prepared-form.ts";
import type { SendOutcomeName } from "./send-outcome.ts";
import { earlierSendTextOf, outcomeWords } from "./send-texts.ts";

export const hostOfReport = (report: FormReport) =>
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

export const isToldForm = (form: SettledForm) => {
  const outcome = outcomeOfForm(form);
  return outcome !== undefined && outcome !== "withdrawn";
};

export const earlierSendTextsOf = (forms: readonly SettledForm[]) => [
  ...new Set(
    forms.flatMap((form) => {
      const text = earlierSendTextOf(
        hostOfReport(form.report),
        outcomeOfForm(form)
      );
      return text === undefined ? [] : [text];
    })
  ),
];

export const settledFormWordsOf = (forms: readonly SettledForm[]) =>
  forms.filter(isToldForm).flatMap((form) => {
    const outcome = outcomeOfForm(form);
    return outcome === undefined
      ? []
      : [`the form at ${hostOfReport(form.report)}: ${outcomeWords[outcome]}`];
  });

const asksForCode = (form: SettledForm) => outcomeOfForm(form) === "asks_code";

const planLineOf = (report: FormReport) => {
  const plan = planOfReport(report);
  return plan === "" ? "" : ` It holds: ${markUntrustedContent(plan)}`;
};

const stateLineOf = (form: SettledForm) => {
  const { formNumber, report } = form;
  const outcome = outcomeOfForm(form);
  if (outcome === "withdrawn") {
    return `- form ${formNumber}: ${outcomeWords.withdrawn}, so code withdrew its card.${planLineOf(report)}`;
  }
  if (outcome === undefined) {
    return `- form ${formNumber}: ${report._tag === "Prepared" ? "ready, not sent." : "stopped before the last step"}${planLineOf(report)}`;
  }
  if (outcome === "asks_code") {
    return `- form ${formNumber}: ${outcomeWords.asks_code}. Code asked the Owner for that code and enters it. You never see the code: ask nothing about it, and end the step with ${keepWorkingToolName}.`;
  }
  return `- form ${formNumber}: ${outcomeWords[outcome]}. Code told the Owner.`;
};

export const formLinesOf = (forms: readonly SettledForm[]) => [
  ...(forms.length === 0
    ? []
    : ["Forms of this job:", ...forms.map(stateLineOf)]),
  ...(forms.some(isToldForm) && !forms.some(asksForCode)
    ? [
        `The Owner has the message about each form that code told about. Now this job has one task left: the next step. What does this Owner want now, after what happened with the form? When other work is left, do it. Then end with ${finishJobToolName}: the result is one or two short sentences that do or offer the next step, with nothing about the form itself. Only when no step can help this Owner, the result is only that form, and code sends no message.`,
      ]
    : []),
];
