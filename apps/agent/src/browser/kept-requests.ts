import type { BrowserStep } from "./browser-step.ts";
import type { FoundElement } from "./read-page-tree.ts";

const clickedNodeOf = (step: BrowserStep, found: readonly FoundElement[]) =>
  step._tag === "Click"
    ? found.find(({ element }) => element.number === step.element)
        ?.backendNodeId
    : undefined;

export class KeptRequests {
  #lastClicked: number | undefined;
  readonly #ofEarlierSteps = new Set<string>();
  readonly #ofLastStep = new Set<string>();

  startStep(step: BrowserStep, found: readonly FoundElement[]) {
    if (step._tag === "Scroll") {
      return;
    }
    const clicked = clickedNodeOf(step, found);
    const isSameClickAgain =
      clicked !== undefined && clicked === this.#lastClicked;
    this.#lastClicked = clicked;
    if (isSameClickAgain) {
      return;
    }
    for (const fingerprint of this.#ofLastStep) {
      this.#ofEarlierSteps.add(fingerprint);
    }
    this.#ofLastStep.clear();
  }

  stopped(fingerprint: string) {
    this.#ofLastStep.add(fingerprint);
  }

  refusedAtSend(submitWasLastClick: boolean): ReadonlySet<string> {
    return submitWasLastClick
      ? new Set(this.#ofEarlierSteps)
      : new Set([...this.#ofEarlierSteps, ...this.#ofLastStep]);
  }
}
