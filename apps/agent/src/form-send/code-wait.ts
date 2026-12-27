import { DateTime, Effect, Option } from "effect";

import type { BackgroundJobs } from "../background-job/background-jobs.ts";
import type { FormCodeWait } from "../background-job/job-form-codes.ts";
import type { FormKey } from "../background-job/job-forms.ts";
import { jobTurnEventIdPrefixOf } from "../background-job/job-turn-event-id.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import type {
  BrowserTaskQueue,
  PageClose,
} from "../browser-task/browser-task-queue.ts";
import type { CodeOnPage } from "../browser-task/held-page.ts";
import type { OpenPage } from "../browser/open-page.ts";
import type { Journal } from "../journal/journal.ts";
import type { Schedules } from "../schedule/schedules.ts";
import { answerAfterCodeText, noCodeText } from "./code-texts.ts";
import type { CodeLoss } from "./code-texts.ts";
import { failureNameOf } from "./failure-name.ts";
import type { SendOutcomeName } from "./send-outcome.ts";

export interface CodeWaitServices {
  readonly backgroundJobs: Pick<
    BackgroundJobs["Service"],
    "formCodes" | "isRunning" | "wake"
  >;
  readonly browserTaskQueue: BrowserTaskQueue["Service"];
  readonly schedules: Pick<Schedules["Service"], "rearmWithoutFailing">;
  readonly journal: Journal["Service"];
  readonly behavior: Pick<BehaviorConfig, "browserPageHoldMillis">;
}

export type EndServices = Omit<
  CodeWaitServices,
  "behavior" | "browserTaskQueue"
>;

export interface CodeEnd {
  readonly outcome: SendOutcomeName;
  readonly text: string;
}

export const untilOf = (holdMillis: number) =>
  Effect.map(DateTime.now, DateTime.add({ milliseconds: holdMillis }));

export const sendJobMessages = (
  { backgroundJobs, schedules }: Omit<EndServices, "journal">,
  jobId: string
) =>
  schedules.rearmWithoutFailing.pipe(
    Effect.andThen(backgroundJobs.wake(jobId)),
    Effect.catchCause((cause) =>
      Effect.logWarning("The Background Job was not woken after a code", {
        failure: failureNameOf(cause),
      })
    )
  );

export const endCodeWait = Effect.fnUntraced(function* endCodeWait(
  services: EndServices,
  { jobId, formNumber, host }: FormKey & Pick<FormCodeWait, "host">,
  { outcome, text }: CodeEnd
) {
  const { backgroundJobs, journal } = services;
  const isEnded = yield* backgroundJobs.formCodes.end(
    { jobId, formNumber },
    outcome,
    text
  );
  if (!isEnded) {
    return;
  }
  yield* journal
    .append({
      _tag: "FormCodeEnded",
      eventId: `${jobTurnEventIdPrefixOf(jobId)}code-${formNumber}`,
      host,
      outcome,
    })
    .pipe(
      Effect.catchCause((cause) =>
        Effect.logError("The end of a code was not journaled", {
          failure: failureNameOf(cause),
        })
      )
    );
  yield* sendJobMessages(services, jobId);
});

export const lostCodeEnd = (
  wait: Pick<FormCodeWait, "enteredAt" | "host" | "url">,
  loss: CodeLoss
): CodeEnd => ({
  outcome: "unconfirmed",
  text:
    wait.enteredAt === null
      ? noCodeText(wait, loss)
      : answerAfterCodeText(wait, "unconfirmed", []),
});

const endClosedPage = (
  services: CodeWaitServices,
  key: FormKey,
  why: PageClose
) =>
  Effect.gen(function* endClosedPageEffect() {
    const { formCodes, isRunning } = services.backgroundJobs;
    const wait = Option.getOrUndefined(yield* formCodes.byKey(key));
    if (wait === undefined) {
      return;
    }
    const closed = (yield* isRunning(key.jobId)) ? "page_closed" : "stopped";
    yield* endCodeWait(
      services,
      wait,
      lostCodeEnd(wait, why === "hold_ended" ? "in_time" : closed)
    );
  }).pipe(
    Effect.catchCause((cause) =>
      Effect.logError("The end of a page that waits for a code was not told", {
        failure: failureNameOf(cause),
      })
    )
  );

interface CodePageToHold {
  readonly jobId: string;
  readonly page: OpenPage;
  readonly shows: CodeOnPage;
}

export const holdPageForCode = (
  services: CodeWaitServices,
  { jobId, page, shows }: CodePageToHold
) => {
  const holdMillis = services.behavior.browserPageHoldMillis;
  return services.browserTaskQueue
    .hold({
      jobId,
      page,
      shows,
      holdMillis,
      isJobRunning: services.backgroundJobs
        .isRunning(jobId)
        .pipe(Effect.orElseSucceed(() => false)),
      whenClosed: (why) =>
        endClosedPage(services, { jobId, formNumber: shows.formNumber }, why),
    })
    .pipe(Effect.as(holdMillis));
};

export const endLostCodeWaits = Effect.fnUntraced(function* endLostCodeWaits(
  services: EndServices
) {
  for (const wait of yield* services.backgroundJobs.formCodes.lost) {
    yield* endCodeWait(services, wait, lostCodeEnd(wait, "page_closed"));
  }
});
