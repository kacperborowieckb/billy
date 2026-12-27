import { describe, expect, it } from "vitest";

import {
  buttonThatNeedsData,
  pageWaitsForData,
  stoppedSendAfter,
} from "../../src/browser-task/stopped-send.ts";
import type { SavedStep } from "../../src/prepared-form/saved-path.ts";

const button = { kind: "button", name: "Book", occurrence: 0 } as const;
const click = {
  step: { _tag: "Click", element: 1 },
  saved: { _tag: "Click", element: button } satisfies SavedStep,
} as const;
const scroll = { _tag: "Scroll", direction: "down" } as const;
const afterClick = stoppedSendAfter(undefined, {
  ...click,
  triedToSend: true,
  pageStayedTheSame: true,
});

describe(stoppedSendAfter, () => {
  it("keeps the button that waits for data, also after a scroll", () => {
    const afterScroll = stoppedSendAfter(afterClick, {
      step: scroll,
      saved: scroll,
      triedToSend: true,
      pageStayedTheSame: true,
    });

    expect(buttonThatNeedsData(afterScroll)).toStrictEqual(button);
  });

  it("does not blame the statistics that a scroll sends", () => {
    expect(
      stoppedSendAfter(undefined, {
        step: scroll,
        saved: scroll,
        triedToSend: true,
        pageStayedTheSame: true,
      })
    ).toBeUndefined();
  });

  it("keeps a stopped request of a select, with no button", () => {
    const stopped = stoppedSendAfter(undefined, {
      step: { _tag: "Choose", element: 1, option: "4 people" },
      saved: undefined,
      triedToSend: true,
      pageStayedTheSame: false,
    });

    expect(stopped).toStrictEqual({ pageStayedTheSame: false });
    expect(pageWaitsForData(stopped)).toBe(false);
  });

  it("forgets it after a later click that sends nothing", () => {
    expect(
      stoppedSendAfter(afterClick, {
        ...click,
        triedToSend: false,
        pageStayedTheSame: true,
      })
    ).toBeUndefined();
  });
});
