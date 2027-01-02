import { Effect, Option, Schedule } from "effect";

import { BackgroundJobs } from "../background-job/background-jobs.ts";
import type {
  ExpectedCode,
  FormCodeWait,
} from "../background-job/job-form-codes.ts";
import type { FormKey } from "../background-job/job-forms.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { BrowserTaskQueue } from "../browser-task/browser-task-queue.ts";
import { showsCodeOf } from "../browser-task/held-page.ts";
import type { HeldPage } from "../browser-task/held-page.ts";
import type { Event } from "../event.ts";
import { isFeedbackCommand } from "../feedback/sent-feedback.ts";
import { Journal } from "../journal/journal.ts";
import { Schedules } from "../schedule/schedules.ts";
import { codeInMessage } from "./code-in-message.ts";
import {
  answerAfterCodeText,
  codeMark,
  lateCodeText,
  lateNumberMark,
  unclearNumberMark,
  unusedCodeText,
  wrongAgainText,
  wrongCodeText,
} from "./code-texts.ts";
import {
  endCodeWait,
  holdPageForCode,
  lostCodeEnd,
  sendJobMessages,
  untilOf,
} from "./code-wait.ts";
import type { CodeWaitServices } from "./code-wait.ts";
import { enterCode } from "./enter-code.ts";
import type { CodeResult } from "./enter-code.ts";
import { failureNameOf } from "./failure-name.ts";
import { notConfirmed } from "./send-outcome.ts";

export interface TakenCode {
  readonly expected: ExpectedCode;
  readonly code: string;
}

export interface MessageWithoutCode {
  readonly event: Event;
  readonly isOnlyCode: boolean;
  readonly taken: TakenCode | undefined;
}

const typingCodeText = "typing the code";

const mostQuestions = 2;
const longestTurnWait = "1 minute";
const sendCheckInterval = "1 second";
const longestSendWait = "3 minutes";

export const withoutOwnerCode = Effect.fnUntraced(function* withoutOwnerCode(
  { browserPageHoldMillis }: Pick<BehaviorConfig, "browserPageHoldMillis">,
  event: Event
): Effect.fn.Return<MessageWithoutCode, unknown, BackgroundJobs> {
  const untouched = { event, isOnlyCode: false, taken: undefined };
  if (event._tag !== "OwnerMessage") {
    return untouched;
  }
  const found = codeInMessage(event.text);
  if (found === undefined) {
    return untouched;
  }
  const { formCodes } = yield* BackgroundJobs;
  const expected = Option.getOrUndefined(
    yield* formCodes.expected(browserPageHoldMillis)
  );
  if (expected === undefined) {
    return untouched;
  }
  if (found._tag === "Unclear" || isFeedbackCommand(event)) {
    const markOf =
      expected.state === "ended" ? lateNumberMark : unclearNumberMark;
    return {
      ...untouched,
      event: { ...event, text: found.textWith(markOf(expected.host)) },
    };
  }
  return {
    event: { ...event, text: found.textWith(codeMark(expected.host)) },
    isOnlyCode: found.isAlone,
    taken: { expected, code: found.code },
  };
});

const settleEntry = Effect.fnUntraced(function* settleEntry(
  services: CodeWaitServices,
  wait: FormCodeWait,
  { held, result }: { readonly held: HeldPage; readonly result: CodeResult }
) {
  const { shows, page } = held;
  if (result._tag === "Answered") {
    yield* endCodeWait(services, wait, {
      outcome: result.answer,
      text: answerAfterCodeText(wait, result.answer, result.lines),
    });
    return;
  }
  if (result._tag === "NotEntered") {
    yield* endCodeWait(
      services,
      wait,
      lostCodeEnd({ ...wait, enteredAt: null }, "not_entered")
    );
    return;
  }
  if (wait.questions >= mostQuestions || shows._tag !== "CodePage") {
    yield* endCodeWait(services, wait, {
      outcome: "unconfirmed",
      text: wrongAgainText(wait),
    });
    return;
  }
  const holdMillis = yield* holdPageForCode(services, {
    jobId: wait.jobId,
    page,
    shows,
  });
  yield* services.backgroundJobs.formCodes.askAgain(
    wait,
    yield* untilOf(holdMillis),
    wrongCodeText(wait, holdMillis)
  );
  yield* sendJobMessages(services, wait.jobId);
});

const endWithoutPage = Effect.fnUntraced(function* endWithoutPage(
  services: CodeWaitServices,
  key: FormKey
) {
  const wait = yield* services.backgroundJobs.formCodes.byKey(key);
  if (Option.isSome(wait) && wait.value.endedAt === null) {
    yield* endCodeWait(
      services,
      wait.value,
      lostCodeEnd(wait.value, "page_closed")
    );
  }
});

const enterInTurn = Effect.fnUntraced(function* enterInTurn(
  services: CodeWaitServices,
  key: FormKey,
  code: string
) {
  const { backgroundJobs, browserTaskQueue } = services;
  const held = Option.flatten(
    yield* Effect.timeoutOption(
      browserTaskQueue.turn(showsCodeOf(key)),
      longestTurnWait
    )
  );
  if (Option.isNone(held) || held.value.shows._tag !== "CodePage") {
    yield* endWithoutPage(services, key);
    return;
  }
  const claimed = yield* backgroundJobs.formCodes.claim(key);
  if (Option.isNone(claimed)) {
    return;
  }
  yield* browserTaskQueue.showLive({
    jobId: key.jobId,
    page: held.value.page,
    doing: () => typingCodeText,
  });
  const result = yield* enterCode(held.value, held.value.shows, code).pipe(
    Effect.raceFirst(Effect.as(browserTaskQueue.untilEnded, notConfirmed))
  );
  yield* settleEntry(services, claimed.value, { held: held.value, result });
}, Effect.scoped);

const untilSendIsSettled = (
  { backgroundJobs }: { readonly backgroundJobs: BackgroundJobs["Service"] },
  key: FormKey
) =>
  backgroundJobs.forms.byKey(key).pipe(
    Effect.map(Option.exists(({ sendOutcome }) => sendOutcome === null)),
    Effect.repeat({
      schedule: Schedule.spaced(sendCheckInterval),
      while: (isSending) => isSending,
    }),
    Effect.timeoutOption(longestSendWait)
  );

export const enterOwnerCode = Effect.fnUntraced(
  function* enterOwnerCode(
    behavior: BehaviorConfig,
    { expected, code }: TakenCode
  ) {
    const services = {
      backgroundJobs: yield* BackgroundJobs,
      browserTaskQueue: yield* BrowserTaskQueue,
      schedules: yield* Schedules,
      journal: yield* Journal,
      behavior,
    };
    const { jobId, formNumber, host, state } = expected;
    const key = { jobId, formNumber };
    const { formCodes } = services.backgroundJobs;
    if (state === "sending") {
      yield* untilSendIsSettled(services, key);
    }
    const wait = Option.getOrUndefined(yield* formCodes.byKey(key));
    if (wait === undefined && state === "waiting") {
      return;
    }
    if (wait === undefined || wait.endedAt !== null) {
      yield* formCodes.tell(
        jobId,
        wait === undefined ? unusedCodeText(host) : lateCodeText(wait)
      );
      yield* sendJobMessages(services, jobId);
      return;
    }
    yield* enterInTurn(services, key, code).pipe(
      Effect.catchCause((cause) =>
        Effect.logError("The entry of a code was cut", {
          failure: failureNameOf(cause),
        }).pipe(Effect.andThen(endWithoutPage(services, key)))
      )
    );
  },
  Effect.catchCause((cause) =>
    Effect.logError("A code of the Owner was not used", {
      failure: failureNameOf(cause),
    })
  )
);
