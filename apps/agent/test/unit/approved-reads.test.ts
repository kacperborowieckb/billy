import { describe, expect, it } from "vitest";

import {
  approvedReadLinesOf,
  approvedReadOf,
} from "../../src/background-job/approved-reads.ts";
import type { ListedRead } from "../../src/background-job/approved-reads.ts";
import { readApprovedResultToolName } from "../../src/background-job/read-approved-result-tool-name.ts";
import { forgottenText } from "../../src/forget/forget-stub.ts";

const ranCall = {
  toolName: "search_web",
  input: { query: "flats" },
  callClass: "Read",
} as const;

const listed = (
  toolCallId: string,
  stepNumber: number,
  storedResult: string
): ListedRead => {
  const read = approvedReadOf({ ...ranCall, toolCallId, storedResult });
  if (read === undefined) {
    throw new Error("The call is not a read");
  }
  return { ...read, stepNumber, summary: "Web search" };
};

describe("The lines of approved reads", () => {
  it("keep the newest result and name the parts of the older one that do not fit", () => {
    const lines = approvedReadLinesOf(
      [
        listed("old", 1, JSON.stringify("a".repeat(60))),
        listed("new", 2, JSON.stringify("b".repeat(60))),
      ],
      { pageReadMaxCharacters: 100 }
    ).join("\n");

    expect(lines).toContain("b".repeat(60));
    expect(lines).not.toContain("a".repeat(60));
    expect(lines).toContain(
      `Not here: parts 1 to 1 of 1 of this result. Read the ones that you need with ${readApprovedResultToolName}.`
    );
  });

  it("say that a forgotten result is deleted", () => {
    expect(
      approvedReadLinesOf([listed("gone", 1, forgottenText)], {
        pageReadMaxCharacters: 100,
      })
    ).toContain("Result gone, step 1: Web search: it is deleted.");
  });

  it("hold no result of a change", () => {
    expect(
      approvedReadOf({
        ...ranCall,
        callClass: "Lasting",
        toolCallId: "change",
        storedResult: "{}",
      })
    ).toBeUndefined();
  });
});
