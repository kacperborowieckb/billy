import type { BrowserStep } from "../browser/browser-step.ts";
import type { SavedElement, SavedStep } from "../prepared-form/saved-path.ts";

export interface StoppedSend {
  readonly button?: SavedElement;
  readonly pageStayedTheSame: boolean;
}

interface StepResult {
  readonly step: BrowserStep;
  readonly saved: SavedStep | undefined;
  readonly triedToSend: boolean;
  readonly pageStayedTheSame: boolean;
}

export const stoppedSendAfter = (
  before: StoppedSend | undefined,
  { step, saved, triedToSend, pageStayedTheSame }: StepResult
): StoppedSend | undefined => {
  if (step._tag === "Scroll") {
    return before;
  }
  return triedToSend
    ? {
        pageStayedTheSame,
        ...(saved?._tag === "Click" ? { button: saved.element } : {}),
      }
    : undefined;
};

export const pageWaitsForData = (stopped: StoppedSend | undefined) =>
  stopped?.pageStayedTheSame === true;

export const buttonThatNeedsData = (stopped: StoppedSend | undefined) =>
  pageWaitsForData(stopped) ? stopped?.button : undefined;
