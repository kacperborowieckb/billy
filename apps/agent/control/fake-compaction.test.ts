import { Option } from "effect";
import { describe, expect, it } from "vitest";

import { compactionInstructions } from "../src/personal-agent/compaction-instructions.ts";
import {
  fakeCompactionInputOf,
  fakeCompactionMessage,
  isFakeCompactionRequest,
} from "./fake-compaction.ts";

const request = [
  { role: "system", content: compactionInstructions },
  {
    role: "user",
    content: JSON.stringify({
      summaryTarget: 900,
      earlierSummary: null,
      chat: [{ role: "user" }, { role: "assistant" }],
    }),
  },
];

describe("a fake Compaction call", () => {
  it("is found by the compaction instructions and read as data", () => {
    expect(isFakeCompactionRequest(request)).toBe(true);
    expect(
      isFakeCompactionRequest([{ role: "system", content: "other" }])
    ).toBe(false);
    expect(
      Option.map(fakeCompactionInputOf(request), ({ chat }) => chat.length)
    ).toEqual(Option.some(2));
  });

  it("answers a short Summary, or one that is as big as the chosen tokens", () => {
    expect(fakeCompactionMessage(request, undefined).content).toBe(
      "Fake Summary of 2 chat messages."
    );
    expect(fakeCompactionMessage(request, 100).content).toHaveLength(300);
  });
});
