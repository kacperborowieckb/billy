import type { ModelMessage } from "ai";
import { Option } from "effect";
import { describe, expect, it } from "vitest";

import { grantListOfSteps } from "../../src/approval/grant-list-of-steps.ts";
import { grantsToolName } from "../../src/approval/grants-tool-names.ts";
import { backgroundJobsToolName } from "../../src/background-job/background-jobs-tool-names.ts";
import { listedOwnShowJobOffersOf } from "../../src/background-job/show-job-offers.ts";
import { changesToolName } from "../../src/receipt/changes-tool-names.ts";
import { undoneItemIdsOf } from "../../src/receipt/undo-output.ts";

const stepsOf = (
  toolName: string,
  op: string,
  value: Extract<
    Extract<ModelMessage, { role: "tool" }>["content"][number],
    { type: "tool-result" }
  >["output"] & { type: "json" }
): readonly ModelMessage[] => [
  {
    role: "assistant",
    content: [
      { type: "tool-call", toolCallId: "call-1", toolName, input: { op } },
    ],
  },
  {
    role: "tool",
    content: [
      { type: "tool-result", toolCallId: "call-1", toolName, output: value },
    ],
  },
];

const jobs = {
  type: "json",
  value: {
    jobs: [{ jobId: "job-1", startedBy: "watch", goal: "Find a flat" }],
  },
} as const;

const grants = {
  type: "json",
  value: { grants: [{ grantId: "grant-1", target: "Ana", line: "Mail" }] },
} as const;

describe("A result of a joined tool", () => {
  it("gives a Show me button for the jobs of a list, and none for the jobs of another Operation", () => {
    expect(
      listedOwnShowJobOffersOf(stepsOf(backgroundJobsToolName, "list", jobs))
    ).toHaveLength(1);
    for (const op of ["show_screen", "stop"]) {
      expect(
        listedOwnShowJobOffersOf(stepsOf(backgroundJobsToolName, op, jobs)),
        op
      ).toEqual([]);
    }
  });

  it("gives the Revoke buttons for a list of Grants, and none for a new Grant", () => {
    expect(
      Option.isSome(grantListOfSteps(stepsOf(grantsToolName, "list", grants)))
    ).toBe(true);
    expect(grantListOfSteps(stepsOf(grantsToolName, "ask", grants))).toEqual(
      Option.none()
    );
  });

  it("names the undone item of an undo, and none of a list of changes", () => {
    const undone = {
      type: "json",
      value: {
        undone: true,
        itemId: "u1",
        putBack: "Waiting call stopped",
        undoneTool: "call_mcp_tool",
      },
    } as const;
    const listed = {
      type: "json",
      value: { changes: [{ undoItemId: "u1", undo: "undone" }] },
    } as const;

    expect(undoneItemIdsOf(stepsOf(changesToolName, "undo", undone))).toEqual([
      "u1",
    ]);
    expect(undoneItemIdsOf(stepsOf(changesToolName, "list", listed))).toEqual(
      []
    );
  });
});
