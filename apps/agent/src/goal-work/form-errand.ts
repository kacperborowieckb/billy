import type { JobForm } from "../background-job/job-forms.ts";

type FormOfErrand = Pick<JobForm, "askedAt" | "sendOutcome" | "sendStartedAt">;

const wasShownToOwner = ({
  askedAt,
  sendOutcome,
  sendStartedAt,
}: FormOfErrand) =>
  askedAt !== null || sendOutcome !== null || sendStartedAt !== null;

export const isFormErrandOfOwner = (
  forms: readonly FormOfErrand[],
  wordsOfOwner: readonly unknown[]
) =>
  forms.length > 0 && (wordsOfOwner.length > 0 || forms.some(wasShownToOwner));
