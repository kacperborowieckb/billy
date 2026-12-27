import { Effect } from "effect";
import type { Scope } from "effect";

import type {
  BrowserEngine,
  BrowserSession,
  RecordMachineTime,
} from "../browser/browser-engine.ts";
import type {
  BrowserFailed,
  BrowserFailureReason,
} from "../browser/browser-failed.ts";
import { isEnabled } from "../browser/browser-look.ts";
import type { BrowserLook } from "../browser/browser-look.ts";
import { plainWordsOf } from "../browser/plain-words.ts";
import type { TextMask } from "../contact-details/contact-detail-mask.ts";
import type { PreparedForm } from "../prepared-form/prepared-form.ts";
import { numberOfSaved } from "../prepared-form/saved-path.ts";
import type { SavedElement } from "../prepared-form/saved-path.ts";
import { localDayNow } from "../time/local-day.ts";
import { failureNameOf } from "./failure-name.ts";
import { checkForm } from "./form-check.ts";
import { lookNow, repeatPath } from "./repeat-path.ts";
import type { PathBroken } from "./repeat-path.ts";
import { resultOnPage } from "./result-page.ts";
import type { PageResult } from "./result-page.ts";
import type { SendResult } from "./send-outcome.ts";
import type { ValueToSend } from "./values-to-send.ts";

const turnWait = "20 seconds";
const longestPreparation = "2 minutes";
const longestSend = "45 seconds";
const resultLooks = 10;
const resultLookWait = "1 second";

export interface FormSend {
  readonly form: PreparedForm;
  readonly values: readonly ValueToSend[];
  readonly mask: TextMask;
  readonly timeZone: string;
  readonly engine: BrowserEngine["Service"];
  readonly turn: Effect.Effect<void, never, Scope.Scope>;
  readonly untilEnded: Effect.Effect<void>;
  readonly recordMachineTime: RecordMachineTime;
  readonly claim: Effect.Effect<boolean>;
}

const retryReasons: ReadonlySet<BrowserFailureReason> = new Set([
  "engine_unavailable",
  "rate_limited",
  "connection_dropped",
  "timed_out",
  "page_unreachable",
]);

const askAgain = (form: PreparedForm, why: string): SendResult => ({
  _tag: "AskAgain",
  why,
  form,
});

const notSent = (why: string): SendResult => ({ _tag: "NotSent", why });

const typedOtherwise = notSent("the site changed what I typed");

const resultOfFailure = (
  form: PreparedForm,
  { reason }: BrowserFailed
): SendResult => {
  if (reason === "excluded_site") {
    return { _tag: "Stopped", reason: "excluded_site" };
  }
  return retryReasons.has(reason)
    ? askAgain(form, "the site did not answer in time")
    : notSent("the form did not work as before");
};

const resultOfBrokenPath = ({ missing, look }: PathBroken): SendResult =>
  look.asksHumanProof === true
    ? { _tag: "Stopped", reason: "challenge" }
    : { _tag: "Gone", missing };

const elementOf = (saved: SavedElement, { elements }: BrowserLook) => {
  const number = numberOfSaved(saved, elements);
  return elements.find((element) => element.number === number);
};

const digitsOf = (text: string) => text.replaceAll(/\D/gu, "");

const holdsValue = (
  shown: string,
  { value, isPhone }: Pick<ValueToSend, "value" | "isPhone">
) =>
  isPhone
    ? digitsOf(shown) === digitsOf(value)
    : plainWordsOf(shown) === plainWordsOf(value);

interface TypedField extends Pick<ValueToSend, "value" | "isPhone"> {
  readonly field: SavedElement;
}

const fieldsOf = ({
  form: { text, textField },
  values,
}: FormSend): readonly TypedField[] => [
  ...values,
  ...(text === undefined || textField === undefined
    ? []
    : [{ field: textField, value: text, isPhone: false }]),
];

const termsBoxesIn = (look: BrowserLook, { terms }: PreparedForm) =>
  look.elements.filter(
    ({ kind, name }) => kind === "checkbox" && terms.includes(name)
  );

const isTicked = ({ states }: BrowserLook["elements"][number]) =>
  states.includes("selected");

const linesOf = (text: string) => text.split("\n");

const withoutTypedLines = (
  after: BrowserLook,
  before: BrowserLook,
  fields: readonly TypedField[]
): BrowserLook => {
  const typed = fields
    .flatMap(({ value }) => linesOf(value))
    .map(plainWordsOf)
    .filter((words) => words !== "");
  const untyped = (textOf: (look: BrowserLook) => string) => {
    const known = new Set(linesOf(textOf(before)));
    return linesOf(textOf(after))
      .filter(
        (line) =>
          known.has(line) ||
          !typed.some((words) => plainWordsOf(line).includes(words))
      )
      .join("\n");
  };
  return {
    ...after,
    text: untyped(({ text }) => text),
    settledText: untyped(({ settledText }) => settledText),
  };
};

const fillForm = Effect.fnUntraced(function* fillForm(
  session: BrowserSession,
  send: FormSend,
  seen: BrowserLook
) {
  const fields = fieldsOf(send);
  yield* session.holdValues({
    host: send.form.host,
    values: fields.map(({ value }) => value),
  });
  for (const { field, value } of fields) {
    const element = elementOf(field, yield* lookNow(session));
    if (element === undefined || !isEnabled(element.states)) {
      return;
    }
    yield* session.run({ _tag: "Type", element: element.number, text: value });
  }
  for (const name of send.form.terms) {
    const box = termsBoxesIn(yield* lookNow(session), send.form).find(
      (element) => element.name === name && !isTicked(element)
    );
    if (box !== undefined) {
      yield* session.run({ _tag: "Click", element: box.number });
    }
  }
  const look = yield* lookNow(session);
  const isFilled =
    fields.every((field) =>
      holdsValue(elementOf(field.field, look)?.value ?? "", field)
    ) && termsBoxesIn(look, send.form).every(isTicked);
  return isFilled ? withoutTypedLines(look, seen, fields) : undefined;
});

const resultAfterClick = Effect.fnUntraced(function* resultAfterClick(
  session: BrowserSession,
  { form, mask }: FormSend,
  before: BrowserLook
) {
  let result: PageResult = { answer: "unconfirmed", lines: [] };
  for (let look = 0; look < resultLooks; look += 1) {
    result = resultOnPage(yield* lookNow(session), {
      before,
      submit: form.submit,
      isConfirmedLater: form.laterQuote !== undefined,
      isOnlyText: form.text !== undefined && form.facts.length === 0,
      mask,
    });
    if (result.answer !== "unconfirmed") {
      break;
    }
    yield* Effect.sleep(resultLookWait);
  }
  return result;
});

const notConfirmed: SendResult = {
  _tag: "Answered",
  answer: "unconfirmed",
  lines: [],
};

const clickOnce = Effect.fnUntraced(function* clickOnce(
  session: BrowserSession,
  send: FormSend,
  { look, submit }: { readonly look: BrowserLook; readonly submit: number }
): Effect.fn.Return<SendResult, BrowserFailed> {
  const { form } = send;
  const report = yield* session.send({
    element: submit,
    ...(form.question === undefined ? {} : { accepts: form.question }),
  });
  if (report._tag === "NotClicked") {
    return notSent("the last button did not work");
  }
  if (!report.mayHaveSent) {
    return report.question === undefined
      ? notSent("the site did not accept the form")
      : askAgain(
          { ...form, question: report.question },
          `the site asks one more question: "${report.question}"`
        );
  }
  return {
    _tag: "Answered",
    ...(yield* resultAfterClick(session, send, look)),
  };
});

const sendInSession = Effect.fnUntraced(function* sendInSession(
  session: BrowserSession,
  send: FormSend
): Effect.fn.Return<SendResult, BrowserFailed | PathBroken> {
  const { form } = send;
  const ready = yield* Effect.gen(function* readyEffect() {
    const seen = yield* repeatPath(session, form.path, form.submit);
    const found = checkForm(form, seen, yield* localDayNow(send.timeZone));
    if (found._tag !== "Same") {
      return found;
    }
    const look = yield* fillForm(session, send, seen);
    if (look === undefined) {
      return typedOtherwise;
    }
    const checked = checkForm(form, look, yield* localDayNow(send.timeZone));
    if (checked._tag !== "Same") {
      return checked;
    }
    const submit = numberOfSaved(form.submit, look.elements);
    return submit === undefined
      ? { _tag: "Gone" as const, missing: form.submit.name }
      : { _tag: "Ready" as const, look, submit };
  }).pipe(
    Effect.timeoutOrElse({
      duration: longestPreparation,
      orElse: () =>
        Effect.succeed(askAgain(form, "the site did not answer in time")),
    })
  );
  if (ready._tag !== "Ready") {
    return ready;
  }
  if (!(yield* send.claim)) {
    return notSent("this form was sent or stopped before");
  }
  return yield* clickOnce(session, send, ready).pipe(
    Effect.timeoutOrElse({
      duration: longestSend,
      orElse: () => Effect.succeed(notConfirmed),
    }),
    Effect.catchCause((cause) =>
      Effect.logWarning("The browser failed after the send started", {
        failure: failureNameOf(cause),
      }).pipe(Effect.as(notConfirmed))
    )
  );
});

const openAndSend = (send: FormSend) =>
  Effect.gen(function* openAndSendEffect() {
    const { form, engine, timeZone, recordMachineTime } = send;
    const session = yield* engine.open(
      { locale: form.locale, timeZone },
      recordMachineTime
    );
    return yield* sendInSession(session, send);
  }).pipe(
    Effect.scoped,
    Effect.catchTags({
      BrowserFailed: (failure) =>
        Effect.succeed(resultOfFailure(send.form, failure)),
      PathBroken: (broken) => Effect.succeed(resultOfBrokenPath(broken)),
    })
  );

export const sendForm = (request: FormSend): Effect.Effect<SendResult> =>
  Effect.suspend(() => {
    let isClaimed = false;
    const send: FormSend = {
      ...request,
      claim: request.claim.pipe(
        Effect.tap((claimed) =>
          Effect.sync(() => {
            isClaimed = claimed;
          })
        )
      ),
    };
    const sending = Effect.gen(function* sendFormEffect() {
      const hasTurn = yield* send.turn.pipe(
        Effect.as(true),
        Effect.timeoutOrElse({
          duration: turnWait,
          orElse: () => Effect.succeed(false),
        })
      );
      return hasTurn
        ? yield* openAndSend(send)
        : askAgain(send.form, "my browser is busy with other work");
    }).pipe(Effect.scoped);
    const ended = send.untilEnded.pipe(
      Effect.map(() =>
        isClaimed ? notConfirmed : notSent("the work was stopped")
      )
    );
    return Effect.raceFirst(sending, ended);
  });
