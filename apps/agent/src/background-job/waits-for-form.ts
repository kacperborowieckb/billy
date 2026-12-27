import { Effect, Option } from "effect";

import type { ContactDetails } from "../contact-details/contact-details.ts";
import { formsOfReport } from "../prepared-form/prepared-form.ts";
import type { BackgroundJobs } from "./background-jobs.ts";
import { keepWorkingToolName } from "./job-turn-tools.ts";

interface FormWaitServices {
  readonly backgroundJobs: Pick<
    BackgroundJobs["Service"],
    "formCodes" | "forms"
  >;
  readonly contactDetails: Pick<ContactDetails["Service"], "known">;
}

export const waitsForDetailOf = Effect.fnUntraced(function* waitsForDetailOf(
  { backgroundJobs, contactDetails }: FormWaitServices,
  jobId: string
) {
  const asking = yield* backgroundJobs.forms.waitsForDetail(jobId);
  if (Option.isNone(asking)) {
    return false;
  }
  const names = formsOfReport(asking.value.report).flatMap(
    ({ details }) => details
  );
  const { missing } = yield* contactDetails.known(names);
  return missing.length > 0;
});

const refusal = (what: string) =>
  `The job did not end, because ${what} waits for the Owner. End this step with ${keepWorkingToolName}: the next step starts after the Owner answers.`;

export const refusalWhileFormWaits = Effect.fnUntraced(
  function* refusalWhileFormWaits(
    services: FormWaitServices,
    { jobId, hasFormCard }: { jobId: string; hasFormCard: () => boolean }
  ) {
    if (hasFormCard()) {
      return refusal("a Form Card");
    }
    if (yield* services.backgroundJobs.formCodes.waitsForCode(jobId)) {
      return refusal("a question about a code");
    }
    return (yield* waitsForDetailOf(services, jobId))
      ? refusal("a question about a detail")
      : undefined;
  }
);
