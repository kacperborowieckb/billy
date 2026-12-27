import { DateTime, Duration, Effect, Option, Schema } from "effect";

import type { CodeOffer } from "../approval/code-offer.ts";
import { targetArguments } from "../approval/deciding-values.ts";
import type { BackgroundJobs } from "../background-job/background-jobs.ts";
import {
  finishJobToolName,
  keepWorkingToolName,
} from "../background-job/job-turn-tools.ts";
import { contactDetailWords } from "../contact-details/contact-detail-names.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import type { AgentTool } from "../model-gateway/agent-tool.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type { RecordedToolServices } from "../personal-agent/recorded-tool.ts";
import { joinedWords } from "../prepared-form/form-message.ts";
import { formsOfReport } from "../prepared-form/prepared-form.ts";
import type { PreparedForm } from "../prepared-form/prepared-form.ts";
import type { CardServices, JobStep } from "../run-tools/tool-declaration.ts";
import { lastMinuteOfLocalDay } from "../time/local-day.ts";
import { instantOfLocalDueTime } from "../time/local-due-time.ts";
import { earlierSendTextsOf, isToldForm } from "./form-lines.ts";
import { formOfferOf, noCardReasonOf, tooLongReason } from "./form-offer.ts";
import {
  completeFormDetailsToolName,
  offerFormToolName,
} from "./form-tool-names.ts";
import { runTappedSend } from "./run-tapped-send.ts";
import type { TappedSendServices } from "./run-tapped-send.ts";
import type { SendOutcomeName } from "./send-outcome.ts";
import { runOutcomeOfSend } from "./settle-send.ts";

const formNumberField = Schema.Int.pipe(
  Schema.annotate({
    description: "The number of the form, from the task that prepared it.",
  })
);

const startsAtField = Schema.optionalKey(
  Schema.String.pipe(
    Schema.annotate({
      description:
        "When the offer has a date and a time, its start in the time zone of the Owner, as YYYY-MM-DDTHH:MM. The card ends then. With several options, the earliest one.",
    })
  )
);

const ShownInput = Schema.Struct({
  form: formNumberField,
  startsAt: startsAtField,
});

const OfferFormInput = Schema.Struct({
  form: formNumberField,
  startsAt: startsAtField,
  option: Schema.optionalKey(Schema.Int),
  details: Schema.optionalKey(Schema.Array(Schema.String)),
  until: Schema.optionalKey(Schema.String),
});

type FormOfferInput = typeof OfferFormInput.Type;

const longestCardLife = Duration.days(7);

const formNotSentMessage =
  "Nothing was sent. A form goes out only after the Owner taps its card.";

const refuse = (message: string) => Effect.fail(new ToolFailed({ message }));

const finishWithLinkHint = (form: number) =>
  `The Owner does the last step: ${finishJobToolName} with [{"form": ${form}}] gives the message with the link.`;

const notReached = Effect.mapError(
  () => new ToolFailed({ message: "The form was not reached. No card waits." })
);

export interface OfferFormServices
  extends
    RecordedToolServices,
    Omit<TappedSendServices, "backgroundJobs" | "database" | "draftProposal"> {
  readonly backgroundJobs: Pick<
    BackgroundJobs["Service"],
    "byId" | "formCodes" | "forms" | "isRunning" | "raiseTrust" | "wake"
  >;
}

const cardEndOf = Effect.fnUntraced(function* cardEndOf(
  { ownerTimeZone }: Pick<OfferFormServices, "ownerTimeZone">,
  forms: readonly PreparedForm[],
  startsAt: string | undefined
) {
  const now = yield* DateTime.now;
  const timeZone = Option.match(yield* ownerTimeZone, {
    onNone: () => "UTC",
    onSome: DateTime.zoneToString,
  });
  const start =
    startsAt === undefined
      ? Option.none<DateTime.Utc>()
      : Option.filter(
          instantOfLocalDueTime(
            startsAt,
            DateTime.zoneMakeNamedUnsafe(timeZone)
          ),
          DateTime.isGreaterThan(now)
        );
  const endsOfDays = forms.flatMap(({ onlyOnDay }) =>
    onlyOnDay === undefined
      ? []
      : Option.toArray(lastMinuteOfLocalDay(onlyOnDay, timeZone))
  );
  const end = DateTime.makeUnsafe(
    Math.min(
      ...[
        DateTime.addDuration(now, longestCardLife),
        ...Option.toArray(start),
        ...endsOfDays,
      ].map(DateTime.toEpochMillis)
    )
  );
  return Option.liftPredicate(end, DateTime.isGreaterThan(now));
});

const offerOf = Effect.fnUntraced(function* offerOf(
  services: OfferFormServices,
  jobId: string,
  { form: formNumber, startsAt }: FormOfferInput
): Effect.fn.Return<CodeOffer, ToolFailed> {
  const { backgroundJobs, browserEngine, contactDetails } = services;
  const row = Option.getOrUndefined(
    yield* notReached(backgroundJobs.forms.byKey({ jobId, formNumber }))
  );
  if (row === undefined) {
    return yield* refuse(`This job has no form with the number ${formNumber}.`);
  }
  if (isToldForm(row)) {
    return yield* refuse(
      `The Owner tapped this form already and has the message about it. End with ${finishJobToolName} and [{"form": ${formNumber}}]: code then says nothing twice.`
    );
  }
  yield* notReached(backgroundJobs.forms.offerAgain(row));
  const forms = formsOfReport(row.report);
  if (forms.length === 0) {
    return yield* refuse(
      `The site stopped before the last step, so there is no card. ${finishWithLinkHint(formNumber)}`
    );
  }
  if (!browserEngine.maySendForms) {
    return yield* refuse(
      `The sending of forms is off. ${finishWithLinkHint(formNumber)}`
    );
  }
  const reason = noCardReasonOf(forms);
  if (reason !== undefined) {
    return yield* refuse(
      `Code can make no card, because ${reason}. ${finishWithLinkHint(formNumber)}`
    );
  }
  const { known, missing } = yield* notReached(
    contactDetails.known([...new Set(forms.flatMap(({ details }) => details))])
  );
  if (missing.length > 0) {
    return yield* refuse(
      `The form needs the ${joinedWords(missing.map((name) => contactDetailWords[name]))} of the Owner, and it is not kept. Call ${completeFormDetailsToolName} first.`
    );
  }
  const end = yield* cardEndOf(services, forms, startsAt);
  if (Option.isNone(end)) {
    return yield* refuse(
      "The page gave no date, and the day changed after the form was prepared. Prepare the form again."
    );
  }
  const until = end.value;
  const offer = formOfferOf({
    formNumber,
    forms,
    details: known,
    until,
    earlierSends: earlierSendTextsOf(
      yield* notReached(backgroundJobs.forms.ofJob(jobId))
    ),
  });
  if (offer === undefined) {
    return yield* refuse(
      `Code can make no card, because ${tooLongReason}. ${finishWithLinkHint(formNumber)}`
    );
  }
  const job = yield* notReached(backgroundJobs.byId(jobId));
  if (Option.isSome(job)) {
    yield* notReached(
      backgroundJobs.raiseTrust(
        jobId,
        job.value.trust,
        known.map(({ detailId }) => detailId)
      )
    );
  }
  return { ...offer, expiresAt: until };
});

export const offerFormTool = (
  services: OfferFormServices,
  { jobId, stepNumber }: Pick<JobStep, "jobId" | "stepNumber">,
  cards: CardServices | undefined
): AgentTool =>
  recordedTool<FormOfferInput, { readonly outcome: SendOutcomeName }, unknown>(
    services,
    {
      name: offerFormToolName,
      description: `Make the Form Card of a form that is ready. Code writes the card: the host, what the Owner gets, each value that is sent, and the terms, with one button for each option. One tap of the Owner sends the form one time, and code tells the Owner what the site answered. Then end the step with ${keepWorkingToolName}.`,
      inputSchema: OfferFormInput,
      shownInputSchema: ShownInput,
      callClass: "AlwaysAsk",
      ownerTap: "BeforeEveryRun",
      decidingValues: ({ form }) =>
        Effect.succeed(targetArguments("form", [String(form)], [])),
      failureMessage: formNotSentMessage,
      hasExternalEffect: true,
      codeOfferOf: (input) =>
        offerOf(services, jobId, input).pipe(Effect.map(Option.some)),
      approvedRunOutcomeOf: ({ outcome }) => runOutcomeOfSend(outcome),
      work: ({ form, option, details, until }, { ownerApproval }) =>
        ownerApproval?.shownInCodeCard !== true ||
        cards === undefined ||
        option === undefined ||
        details === undefined ||
        until === undefined
          ? refuse(formNotSentMessage)
          : runTappedSend(
              { ...services, ...cards },
              {
                jobId,
                stepNumber,
                formNumber: form,
                option,
                details,
                until: DateTime.makeUnsafe(until),
                trustLevel: ownerApproval.questionTurn.trustLevel,
              }
            ).pipe(Effect.map((outcome) => ({ outcome }))),
    }
  );
