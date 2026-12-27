import { Data, Effect } from "effect";

import type { BrowserSession } from "../browser/browser-engine.ts";
import { isEnabled } from "../browser/browser-look.ts";
import type { BrowserLook } from "../browser/browser-look.ts";
import type { BrowserStep } from "../browser/browser-step.ts";
import { monthShownIn } from "../prepared-form/month-shown.ts";
import { numberOfSaved } from "../prepared-form/saved-path.ts";
import type { SavedElement, SavedStep } from "../prepared-form/saved-path.ts";

export class PathBroken extends Data.TaggedError("PathBroken")<{
  readonly missing: string;
  readonly look: BrowserLook;
}> {}

const latePageLooks = 4;

const lateLookWait = "1 second";

export const lookNow = (session: BrowserSession) =>
  session.look({ screenshot: false });

const usableNumberOf = (element: SavedElement, { elements }: BrowserLook) => {
  const number = numberOfSaved(element, elements);
  const found = elements.find((candidate) => candidate.number === number);
  return found !== undefined && isEnabled(found.states) ? number : undefined;
};

export const lookThatShows = Effect.fnUntraced(function* lookThatShows(
  session: BrowserSession,
  element: SavedElement
) {
  let look = yield* lookNow(session);
  for (let again = 1; again < latePageLooks; again += 1) {
    if (usableNumberOf(element, look) !== undefined) {
      break;
    }
    yield* Effect.sleep(lateLookWait);
    look = yield* lookNow(session);
  }
  return look;
});

const stepOnPage = Effect.fnUntraced(function* stepOnPage(
  session: BrowserSession,
  step: Extract<SavedStep, { readonly element: SavedElement }>
) {
  const look = yield* lookThatShows(session, step.element);
  const element = usableNumberOf(step.element, look);
  if (element === undefined) {
    return yield* new PathBroken({ missing: step.element.name, look });
  }
  if (step._tag !== "Click") {
    return { ...step, element };
  }
  const { month, stopsSending } = step;
  if (month !== undefined && monthShownIn(look.text) !== month) {
    return yield* new PathBroken({ missing: month, look });
  }
  return {
    _tag: "Click",
    element,
    ...(stopsSending === undefined ? {} : { stopsSending }),
  } satisfies BrowserStep;
});

export const repeatPath = Effect.fnUntraced(function* repeatPath(
  session: BrowserSession,
  path: readonly SavedStep[],
  submit: SavedElement
) {
  for (const step of path) {
    yield* session.run(
      "element" in step ? yield* stepOnPage(session, step) : step
    );
  }
  return yield* lookThatShows(session, submit);
});
