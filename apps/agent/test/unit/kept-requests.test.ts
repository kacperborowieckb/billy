import { describe, expect, it } from "vitest";

import { KeptRequests } from "../../src/browser/kept-requests.ts";
import type { FoundElement } from "../../src/browser/read-page-tree.ts";
import { fingerprintOf, SendGate } from "../../src/browser/send-gate.ts";

const found = [
  { element: { number: 1 }, backendNodeId: 11 },
  { element: { number: 2 }, backendNodeId: 12 },
] as unknown as readonly FoundElement[];

const click = (element: number) => ({ _tag: "Click", element }) as const;

const postTo = (path: string) => ({
  method: "POST",
  url: `http://booking.test${path}`,
  postData: "held",
  resourceType: "Fetch",
  isMainDocument: false,
});

const answerAfter = (kept: KeptRequests, submitWasLastClick: boolean) =>
  new SendGate(
    { host: "booking.test", values: [] },
    kept.refusedAtSend(submitWasLastClick)
  ).answerTo(postTo("/hold"));

const hold = fingerprintOf(postTo("/hold"));

describe("A request that code stopped before the tap", () => {
  it("does not leave through the gate of the send, and a new request does", () => {
    const kept = new KeptRequests();
    kept.startStep(click(1), found);
    kept.stopped(hold);

    expect(answerAfter(kept, false)).toBe("refuse");
    expect(answerAfter(new KeptRequests(), false)).toBe("send");
  });

  it("leaves when the tapped button made it with the last click, also after two clicks", () => {
    const kept = new KeptRequests();
    kept.startStep(click(1), found);
    kept.stopped(hold);
    kept.startStep({ _tag: "Scroll", direction: "down" }, found);
    kept.startStep(click(1), found);
    kept.stopped(hold);

    expect(answerAfter(kept, true)).toBe("send");
  });

  it("does not leave when a different button made it", () => {
    const kept = new KeptRequests();
    kept.startStep(click(1), found);
    kept.stopped(hold);
    kept.startStep(click(2), found);

    expect(answerAfter(kept, true)).toBe("refuse");
  });
});
