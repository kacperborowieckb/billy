import type { JobForm } from "../background-job/job-forms.ts";
import { formMessageOf } from "../prepared-form/form-message.ts";
import { formsOfReport } from "../prepared-form/prepared-form.ts";
import { hostOfReport, outcomeOfForm } from "./form-lines.ts";
import { stoppedFormTextOf } from "./send-texts.ts";

export const droppedFormTextOf = (forms: readonly JobForm[]) => {
  const lastReady = forms.findLast(
    ({ report }) => formsOfReport(report).length > 0
  );
  if (lastReady === undefined) {
    return;
  }
  const outcome = outcomeOfForm(lastReady);
  if (outcome === undefined) {
    return formMessageOf(lastReady.report);
  }
  return outcome === "withdrawn"
    ? stoppedFormTextOf(hostOfReport(lastReady.report))
    : undefined;
};
