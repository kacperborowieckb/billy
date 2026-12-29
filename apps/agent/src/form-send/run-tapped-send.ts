import { DateTime, Effect, Option } from "effect";

import { jobTurnEventIdOf } from "../background-job/job-turn-event-id.ts";
import type { BrowserTaskQueue } from "../browser-task/browser-task-queue.ts";
import { kindOfStep } from "../browser-task/browser-task-result.ts";
import { showsFormOf } from "../browser-task/held-page.ts";
import { machineCostUsdOf } from "../browser/browser-engine.ts";
import type { BrowserEngine } from "../browser/browser-engine.ts";
import { contactDetailMaskOf } from "../contact-details/contact-detail-mask.ts";
import type { ContactDetail } from "../contact-details/contact-details.ts";
import type { Journal } from "../journal/journal.ts";
import type { RecordToolCost } from "../model-gateway/usage-ledger.ts";
import { formsOfReport } from "../prepared-form/prepared-form.ts";
import { holdPageForCode } from "./code-wait.ts";
import type { CodeWaitServices } from "./code-wait.ts";
import { failureNameOf } from "./failure-name.ts";
import { sendForm } from "./send-form.ts";
import { notConfirmed } from "./send-outcome.ts";
import type { SendOutcomeName, SendResult } from "./send-outcome.ts";
import { settleSend } from "./settle-send.ts";
import type { SettleServices, TappedForm } from "./settle-send.ts";
import { valuesToSend } from "./values-to-send.ts";

export interface TappedSendServices extends Omit<
  SettleServices,
  "backgroundJobs"
> {
  readonly backgroundJobs: SettleServices["backgroundJobs"] &
    CodeWaitServices["backgroundJobs"];
  readonly schedules: CodeWaitServices["schedules"];
  readonly behavior: CodeWaitServices["behavior"];
  readonly browserEngine: BrowserEngine["Service"];
  readonly browserTaskQueue: BrowserTaskQueue["Service"];
  readonly journal: Journal["Service"];
  readonly recordToolCost: RecordToolCost;
  readonly ownerTimeZone: Effect.Effect<Option.Option<DateTime.TimeZone.Named>>;
}

export interface FrozenSend extends Omit<TappedForm, "form"> {
  readonly option: number;
  readonly details: readonly string[];
}

const eventIdOf = ({
  jobId,
  stepNumber,
}: Pick<TappedForm, "jobId" | "stepNumber">) =>
  jobTurnEventIdOf(jobId, stepNumber);

export const tappedFormOf = Effect.fnUntraced(function* tappedFormOf(
  { backgroundJobs }: Pick<SettleServices, "backgroundJobs">,
  { option, details: _details, ...send }: FrozenSend
) {
  const row = Option.getOrUndefined(yield* backgroundJobs.forms.byKey(send));
  const form =
    row === undefined ? undefined : formsOfReport(row.report)[option];
  return row === undefined || form === undefined
    ? undefined
    : { row, tapped: { ...send, form } satisfies TappedForm };
});

export const settleLostSend = Effect.fnUntraced(function* settleLostSend(
  services: SettleServices,
  send: FrozenSend
) {
  const found = yield* tappedFormOf(services, send);
  if (found === undefined) {
    return "unconfirmed" satisfies SendOutcomeName;
  }
  const { row, tapped } = found;
  if (row.sendOutcome !== null) {
    return row.sendOutcome;
  }
  return yield* settleSend(
    services,
    tapped,
    row.sendStartedAt === null
      ? { _tag: "AskAgain", why: "I was interrupted", form: tapped.form }
      : notConfirmed
  );
});

const areSameDetails = (
  known: readonly ContactDetail[],
  shown: readonly string[]
) =>
  known.length === shown.length &&
  known.every(({ detailId }) => shown.includes(detailId));

const resultOfSend = Effect.fnUntraced(function* resultOfSend(
  services: TappedSendServices,
  { form, ...tapped }: TappedForm,
  shownDetails: readonly string[]
): Effect.fn.Return<SendResult, unknown> {
  const { browserEngine, browserTaskQueue, contactDetails } = services;
  if (!browserEngine.maySendForms) {
    return { _tag: "NotSent", why: "the sending of forms is off" };
  }
  const { known } = yield* contactDetails.known(form.details);
  const values = valuesToSend(form, known);
  if (values === undefined) {
    return { _tag: "NotSent", why: "a detail that it needs is gone" };
  }
  if (!areSameDetails(known, shownDetails)) {
    return { _tag: "AskAgain", why: "your details changed", form };
  }
  const timeZone = Option.match(yield* services.ownerTimeZone, {
    onNone: () => "UTC",
    onSome: DateTime.zoneToString,
  });
  return yield* sendForm({
    form,
    values,
    mask: contactDetailMaskOf(known) ?? ((text) => text),
    timeZone,
    engine: browserEngine,
    turn: browserTaskQueue.turn(
      showsFormOf({
        jobId: tapped.jobId,
        forms: [form],
        visitor: { locale: form.locale, timeZone },
      })
    ),
    untilEnded: browserTaskQueue.untilEnded,
    recordMachineTime: (machineMillis) =>
      services.recordToolCost({
        task: "browser_task",
        eventId: eventIdOf(tapped),
        costUsd: machineCostUsdOf(browserEngine.facts, machineMillis),
      }),
    ...(services.behavior.browserPageHoldMillis > 0
      ? {
          codeHold: {
            closeUnlessHeld: browserTaskQueue.closeUnlessHeld,
            hold: (page, code) =>
              holdPageForCode(services, {
                jobId: tapped.jobId,
                page,
                shows: { ...code, formNumber: tapped.formNumber },
              }),
          },
        }
      : {}),
    showLive: (browser) =>
      browserTaskQueue.showLive({ ...browser, jobId: tapped.jobId }),
    claim: services.backgroundJobs.forms.claimSend(tapped).pipe(Effect.orDie),
  });
});

const journalSend = (
  { journal }: TappedSendServices,
  tapped: TappedForm,
  {
    tappedAt,
    outcome,
  }: { readonly tappedAt: DateTime.Utc; readonly outcome: SendOutcomeName }
) =>
  journal
    .append({
      _tag: "FormSendEnded",
      eventId: eventIdOf(tapped),
      host: tapped.form.host,
      steps: tapped.form.path.map(kindOfStep),
      tappedAt: DateTime.formatIso(tappedAt),
      outcome,
    })
    .pipe(
      Effect.catchCause((cause) =>
        Effect.logError("The send of a form was not journaled", cause)
      )
    );

export const runTappedSend = Effect.fnUntraced(function* runTappedSend(
  services: TappedSendServices,
  send: FrozenSend
) {
  const tappedAt = yield* DateTime.now;
  const found = yield* tappedFormOf(services, send);
  if (
    found === undefined ||
    found.row.sendOutcome !== null ||
    found.row.sendStartedAt !== null
  ) {
    return "failed" satisfies SendOutcomeName;
  }
  const { tapped } = found;
  const outcome = yield* resultOfSend(services, tapped, send.details).pipe(
    Effect.flatMap((result) => settleSend(services, tapped, result)),
    Effect.catchCause((cause) =>
      Effect.logError("The send of a form was cut", {
        failure: failureNameOf(cause),
      }).pipe(Effect.andThen(settleLostSend(services, send)))
    )
  );
  yield* journalSend(services, tapped, { tappedAt, outcome });
  return outcome;
});
