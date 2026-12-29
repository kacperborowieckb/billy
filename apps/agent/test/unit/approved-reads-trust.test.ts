import type { ModelMessage } from "ai";
import { Option } from "effect";
import { describe, expect, it } from "vitest";

import {
  turnStartGiven,
  turnTrustGiven,
} from "../../src/approval/turn-trust.ts";
import { approvedReadOf } from "../../src/background-job/approved-reads.ts";
import type { ApprovedRead } from "../../src/background-job/approved-reads.ts";
import { jobTurnTrustSourceOf } from "../../src/background-job/job-trust.ts";
import { runScriptToolName } from "../../src/code-mode/script-api.ts";
import { markUntrustedContent } from "../../src/notes/note.ts";
import {
  searchWebToolName,
  webSearchDestination,
} from "../../src/web-search/web-search-names.ts";

const outsideText = markUntrustedContent("A flat is free.");

const approvedSearch = approvedReadOf({
  toolCallId: "search",
  toolName: searchWebToolName,
  input: { query: "flats" },
  callClass: "Read",
  storedResult: JSON.stringify({ results: outsideText }),
});

const approvedReads: readonly ApprovedRead[] =
  approvedSearch === undefined ? [] : [approvedSearch];

const sourceOfOwnerJob = jobTurnTrustSourceOf(
  {
    trustLevel: "owner",
    sourceConnections: [],
    ownAccountsRead: [],
    gotUntrustedFileText: false,
    mayHoldPrivateText: false,
    knowsPrivateText: false,
  },
  {
    ownerContext: { role: "user", content: "The Owner." },
    jobContext: { role: "user", content: "The job." },
    approvedReads,
  }
);

const scriptThatReadOutsideText: readonly ModelMessage[] = [
  {
    role: "assistant",
    content: [
      {
        type: "tool-call",
        toolCallId: "script",
        toolName: runScriptToolName,
        input: { sources: {}, script: "" },
      },
    ],
  },
  {
    role: "tool",
    content: [
      {
        type: "tool-result",
        toolCallId: "script",
        toolName: runScriptToolName,
        output: { type: "json", value: { values: outsideText } },
      },
    ],
  },
];

const sourcesAfter = (earlierSteps: readonly ModelMessage[]) =>
  turnTrustGiven(sourceOfOwnerJob, earlierSteps).sourceConnections();

describe("The trust of a Job Turn after an approved search", () => {
  it("has the web as a source, until a Script of the restarted Job Turn closes it", () => {
    expect(sourcesAfter([])).toEqual([webSearchDestination]);
    expect(sourcesAfter(scriptThatReadOutsideText)).toEqual([]);
  });

  it("has a start reason, also when the input shows no part of the result", () => {
    const trust = turnTrustGiven(sourceOfOwnerJob, []);

    expect(trust.current()).toBe("untrusted");
    expect(Option.isNone(trust.change())).toBe(true);
    expect(turnStartGiven(sourceOfOwnerJob).startReason).toEqual(
      Option.some("own_outside_text")
    );
  });
});
