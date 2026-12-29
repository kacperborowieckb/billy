import { describe, expect, it } from "vitest";

import { undoKeyboardOf } from "../../src/channels/telegram/undo-keyboard.ts";
import {
  showJobOfferOf,
  jobStopOfferOf,
} from "../../src/channels/undo-offer.ts";

const jobId = "7b0f1c52-6a0e-4d53-9f0e-0b1f4a6f2c11";

describe("The Show me button in Telegram", () => {
  it("opens the live view of its job, and only there", () => {
    expect(
      undoKeyboardOf({ edgeUrl: "https://edge.test" }, [
        showJobOfferOf(jobId),
        jobStopOfferOf(jobId),
      ])
    ).toEqual([
      [
        {
          text: "Show me",
          web_app: { url: `https://edge.test/live/open?job=${jobId}` },
        },
      ],
      [{ text: "Stop", callback_data: `undo:j${jobId}` }],
    ]);
  });

  it("stays a press for a picture on an Instance with no public address", () => {
    expect(undoKeyboardOf({ edgeUrl: "" }, [showJobOfferOf(jobId)])).toEqual([
      [{ text: "Show me", callback_data: `undo:b${jobId}` }],
    ]);
  });
});
