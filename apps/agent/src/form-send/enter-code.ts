import { Effect } from "effect";

import type { CodeOnPage, HeldPage } from "../browser-task/held-page.ts";
import type { BrowserSession } from "../browser/browser-engine.ts";
import { isEnabled } from "../browser/browser-look.ts";
import type { BrowserLook } from "../browser/browser-look.ts";
import { signsOf } from "../browser/send-gate.ts";
import type { TextMask } from "../contact-details/contact-detail-mask.ts";
import { numberOfSaved } from "../prepared-form/saved-path.ts";
import type { SavedElement } from "../prepared-form/saved-path.ts";
import { codeFieldsOf, codeStepOn } from "./code-page.ts";
import { failureNameOf } from "./failure-name.ts";
import { lookNow, lookThatShows } from "./repeat-path.ts";
import { resultOnPage, saysFailure } from "./result-page.ts";
import { notConfirmed } from "./send-outcome.ts";
import type { AnsweredSend } from "./send-outcome.ts";

const longestEntry = "45 seconds";
const resultLooks = 10;
const resultLookWait = "1 second";

export type CodeResult =
  | AnsweredSend
  | { readonly _tag: "NotAccepted" }
  | { readonly _tag: "NotEntered" };

const notEntered: CodeResult = { _tag: "NotEntered" };

const notAccepted: CodeResult = { _tag: "NotAccepted" };

const usableNumberOf = (saved: SavedElement, { elements }: BrowserLook) => {
  const number = numberOfSaved(saved, elements);
  const element = elements.find((candidate) => candidate.number === number);
  return element !== undefined && isEnabled(element.states)
    ? number
    : undefined;
};

const withoutCode =
  (code: string, mask: TextMask): TextMask =>
  (text) =>
    signsOf(text).includes(signsOf(code)) ? "" : mask(text);

const answerOfSite = Effect.fnUntraced(function* answerOfSite(
  session: BrowserSession,
  { form, before: beforeCode, mask }: CodeOnPage,
  {
    before,
    submit,
    code,
  }: {
    readonly before: BrowserLook;
    readonly submit: SavedElement;
    readonly code: string;
  }
) {
  let result: CodeResult = notConfirmed;
  for (let look = 0; look < resultLooks; look += 1) {
    const after = yield* lookNow(session);
    if (codeFieldsOf(after).length > 0) {
      const step = codeStepOn(after, beforeCode, form);
      if (step._tag === "CodeNotEntered" && step.why === "signs_in") {
        return notConfirmed;
      }
      result = notAccepted;
      if (saysFailure(after, before)) {
        break;
      }
    } else {
      const { answer, lines } = resultOnPage(after, {
        before,
        submit,
        isConfirmedLater: form.laterQuote !== undefined,
        isOnlyText: form.text !== undefined && form.facts.length === 0,
        isAfterCode: true,
        mask: withoutCode(code, mask),
      });
      result =
        answer === "asks_code"
          ? notConfirmed
          : { _tag: "Answered", answer, lines };
      if (answer !== "unconfirmed") {
        break;
      }
    }
    yield* Effect.sleep(resultLookWait);
  }
  return result;
});

export const enterCode = (
  { page: { session } }: Pick<HeldPage, "page">,
  shows: CodeOnPage,
  code: string
): Effect.Effect<CodeResult> =>
  Effect.suspend(() => {
    let mayBeEntered = false;
    const endOfCut = Effect.sync(() =>
      mayBeEntered ? notConfirmed : notEntered
    );
    return Effect.gen(function* enterCodeEffect() {
      const seen = yield* lookThatShows(session, shows.field);
      const step = codeStepOn(seen, shows.before, shows.form);
      if (step._tag !== "CodePage") {
        return notEntered;
      }
      const field = usableNumberOf(step.field, seen);
      if (field === undefined) {
        return notEntered;
      }
      yield* session.holdValues({
        host: shows.form.host,
        values: [...shows.values, code],
      });
      yield* session.run({ _tag: "Type", element: field, text: code });
      mayBeEntered = true;
      const typed = yield* lookThatShows(session, step.submit);
      if (codeFieldsOf(typed).length > 0) {
        const element = usableNumberOf(step.submit, typed);
        if (element === undefined) {
          return notAccepted;
        }
        const report = yield* session.send({ element });
        if (report._tag === "NotClicked") {
          return notEntered;
        }
      }
      return yield* answerOfSite(session, shows, {
        before: seen,
        submit: step.submit,
        code,
      });
    }).pipe(
      Effect.timeoutOrElse({ duration: longestEntry, orElse: () => endOfCut }),
      Effect.catchCause((cause) =>
        Effect.logWarning("The browser failed while a code was entered", {
          failure: failureNameOf(cause),
        }).pipe(Effect.andThen(endOfCut))
      )
    );
  });
