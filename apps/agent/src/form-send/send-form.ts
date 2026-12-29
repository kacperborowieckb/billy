import { Effect, Option } from "effect";
import type { Scope } from "effect";

import type { CodeOnPage, HeldPage } from "../browser-task/held-page.ts";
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
import { openPage } from "../browser/open-page.ts";
import type { OpenPage } from "../browser/open-page.ts";
import { plainWordsOf } from "../browser/plain-words.ts";
import type { TextMask } from "../contact-details/contact-detail-mask.ts";
import type { PreparedForm } from "../prepared-form/prepared-form.ts";
import { isLastClick, numberOfSaved } from "../prepared-form/saved-path.ts";
import type { SavedElement } from "../prepared-form/saved-path.ts";
import { localDayNow } from "../time/local-day.ts";
import { codeStepOn } from "./code-page.ts";
import type { CodeStep } from "./code-page.ts";
import { failureNameOf } from "./failure-name.ts";
import { checkForm } from "./form-check.ts";
import { lookNow, lookThatShows, repeatPath } from "./repeat-path.ts";
import type { PathBroken } from "./repeat-path.ts";
import { resultOnPage } from "./result-page.ts";
import { notConfirmed } from "./send-outcome.ts";
import type { AnsweredSend, SendResult } from "./send-outcome.ts";
import { showPhase } from "./send-phase.ts";
import type { ShowLive } from "./send-phase.ts";
import type { ValueToSend } from "./values-to-send.ts";

const turnWait = "20 seconds";
const longestPreparation = "2 minutes";
const longestPreparationOnHeldPage = "30 seconds";
const longestSend = "45 seconds";
const resultLooks = 10;
const resultLookWait = "1 second";
const codePageLooks = 4;

export interface CodeHold {
  readonly hold: (
    page: OpenPage,
    code: Omit<CodeOnPage, "formNumber">
  ) => Effect.Effect<number>;
  readonly closeUnlessHeld: (page: OpenPage) => Effect.Effect<void>;
}

export interface FormSend {
  readonly form: PreparedForm;
  readonly values: readonly ValueToSend[];
  readonly mask: TextMask;
  readonly timeZone: string;
  readonly engine: BrowserEngine["Service"];
  readonly turn: Effect.Effect<Option.Option<HeldPage>, never, Scope.Scope>;
  readonly untilEnded: Effect.Effect<void>;
  readonly recordMachineTime: RecordMachineTime;
  readonly claim: Effect.Effect<boolean>;
  readonly showLive: ShowLive;
  readonly codeHold?: CodeHold;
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
}: Pick<FormSend, "form" | "values">): readonly TypedField[] => [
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
    ...(isLastClick(send.form.path, send.form.submit)
      ? { submitWasLastClick: true }
      : {}),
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
): Effect.fn.Return<AnsweredSend | CodeStep, BrowserFailed> {
  let result: AnsweredSend | CodeStep = notConfirmed;
  let codeLooks = 0;
  for (let look = 0; look < resultLooks; look += 1) {
    const after = yield* lookNow(session);
    const { answer, lines } = resultOnPage(after, {
      before,
      submit: form.submit,
      isAfterCode: false,
      isConfirmedLater: form.laterQuote !== undefined,
      isOnlyText: form.text !== undefined && form.facts.length === 0,
      mask,
    });
    if (answer === "asks_code") {
      result = codeStepOn(after, before, form);
      codeLooks += 1;
      if (
        result._tag === "CodePage" ||
        result.why === "signs_in" ||
        codeLooks === codePageLooks
      ) {
        break;
      }
    } else {
      result = { _tag: "Answered", answer, lines };
      if (answer !== "unconfirmed") {
        break;
      }
    }
    yield* Effect.sleep(resultLookWait);
  }
  return result;
});

const clickOnce = Effect.fnUntraced(function* clickOnce(
  session: BrowserSession,
  send: FormSend,
  { look, submit }: { readonly look: BrowserLook; readonly submit: number }
): Effect.fn.Return<SendResult | CodeStep, BrowserFailed> {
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
  return yield* resultAfterClick(session, send, look);
});

interface FilledForm {
  readonly _tag: "Filled";
  readonly look: BrowserLook;
  readonly submit: number;
}

const fillWhenSame = Effect.fnUntraced(function* fillWhenSame(
  session: BrowserSession,
  send: FormSend,
  seen: BrowserLook
): Effect.fn.Return<SendResult | FilledForm, BrowserFailed> {
  const { form } = send;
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
    ? { _tag: "Gone", missing: form.submit.name }
    : { _tag: "Filled", look, submit };
});

const heldForCode = Effect.fnUntraced(function* heldForCode(
  page: OpenPage,
  { form, mask, codeHold, ...send }: FormSend,
  {
    before,
    field,
    submit,
  }: Extract<CodeStep, { readonly _tag: "CodePage" }> & {
    readonly before: BrowserLook;
  }
): Effect.fn.Return<SendResult> {
  if (codeHold === undefined) {
    return { _tag: "CodeNotEntered", why: "cannot_enter" };
  }
  const holdMillis = yield* codeHold.hold(page, {
    _tag: "CodePage",
    form,
    before,
    field,
    submit,
    values: fieldsOf({ form, ...send }).map(({ value }) => value),
    mask,
  });
  return { _tag: "AsksCode", holdMillis };
});

const clickWhenFilled = Effect.fnUntraced(function* clickWhenFilled(
  page: OpenPage,
  send: FormSend,
  filled: SendResult | FilledForm
): Effect.fn.Return<SendResult> {
  if (filled._tag !== "Filled") {
    return filled;
  }
  if (!(yield* send.claim)) {
    return notSent("this form was sent or stopped before");
  }
  yield* showPhase(send.showLive, page, "sending");
  const result = yield* clickOnce(page.session, send, filled).pipe(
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
  return result._tag === "CodePage"
    ? yield* heldForCode(page, send, { ...result, before: filled.look })
    : result;
});

const sendOnHeldPage = Effect.fnUntraced(function* sendOnHeldPage(
  { page }: HeldPage,
  send: FormSend
) {
  const { session } = page;
  yield* showPhase(send.showLive, page, "filling_in");
  const filled = yield* lookThatShows(session, send.form.submit).pipe(
    Effect.flatMap((seen) => fillWhenSame(session, send, seen)),
    Effect.timeoutOption(longestPreparationOnHeldPage),
    Effect.catchTag("BrowserFailed", () => Effect.succeedNone)
  );
  if (Option.isNone(filled) || filled.value._tag === "Gone") {
    yield* page.close;
    return Option.none<SendResult>();
  }
  return Option.some(yield* clickWhenFilled(page, send, filled.value));
});

const sendOnNewPage = (send: FormSend) =>
  Effect.gen(function* sendOnNewPageEffect() {
    const { form, engine, timeZone, recordMachineTime } = send;
    const page = yield* openPage(engine, {
      visitor: { locale: form.locale, timeZone },
      recordMachineTime,
      endOfUse: send.codeHold?.closeUnlessHeld ?? (({ close }) => close),
    });
    const { session } = page;
    yield* showPhase(send.showLive, page, "filling_in");
    const filled = yield* repeatPath(session, form.path, form.submit).pipe(
      Effect.flatMap((seen) => fillWhenSame(session, send, seen)),
      Effect.timeoutOrElse({
        duration: longestPreparation,
        orElse: () =>
          Effect.succeed(askAgain(form, "the site did not answer in time")),
      })
    );
    return yield* clickWhenFilled(page, send, filled);
  }).pipe(
    Effect.scoped,
    Effect.catchTags({
      BrowserFailed: (failure) =>
        Effect.succeed(resultOfFailure(send.form, failure)),
      PathBroken: (broken) => Effect.succeed(resultOfBrokenPath(broken)),
    })
  );

const sendInTurn = Effect.fnUntraced(function* sendInTurn(
  held: Option.Option<HeldPage>,
  send: FormSend
) {
  const result = Option.isSome(held)
    ? yield* sendOnHeldPage(held.value, send)
    : Option.none<SendResult>();
  return Option.isSome(result) ? result.value : yield* sendOnNewPage(send);
});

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
      const held = yield* Effect.timeoutOption(send.turn, turnWait);
      return Option.isSome(held)
        ? yield* sendInTurn(held.value, send)
        : askAgain(send.form, "my browser is busy with other work");
    }).pipe(Effect.scoped);
    const ended = send.untilEnded.pipe(
      Effect.map(() =>
        isClaimed ? notConfirmed : notSent("the work was stopped")
      )
    );
    return Effect.raceFirst(sending, ended);
  });
