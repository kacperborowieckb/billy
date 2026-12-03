import { describe, expect, it } from "vitest";

import { approvalRequestOf } from "../../src/approval/approval-request.ts";
import { maxSummaryLength } from "../../src/approval/approval-summary.ts";
import { batchChunksOf } from "../../src/approval/batch-draft.ts";
import type { CallApproval } from "../../src/approval/pending-approval.ts";
import { batchOfCalls, maxCallsPerBatch } from "../../src/approval/proposal.ts";
import type { ProposedAction } from "../../src/approval/proposal.ts";
import {
  approvalBlocksOf,
  editedApprovalBlockOf,
} from "../../src/channels/telegram/approval-keyboard.ts";
import { telegramTextLimit } from "../../src/channels/telegram/telegram-send.ts";

const draftOf = (summary: string) =>
  ({ summary, shortLine: null, ownerSummary: null }) as CallApproval;

const callOf = (summary: string): ProposedAction => ({
  toolName: "create_page",
  frozenInput: {},
  summary,
  quick: false,
});

describe("the chunks of a Batch", () => {
  it("holds at most ten calls", () => {
    const chunks = batchChunksOf(
      Array.from({ length: 11 }, (_, index) => draftOf(`call ${index}`))
    );

    expect(chunks.map((chunk) => chunk.length)).toEqual([maxCallsPerBatch, 1]);
  });

  it("starts a new chunk when the lines would pass the size limit of one Approval line, and cuts no call", () => {
    const long = "x".repeat(maxSummaryLength / 2);
    const chunks = batchChunksOf([long, long, long].map(draftOf));

    expect(chunks.map((chunk) => chunk.length)).toEqual([1, 1, 1]);
  });
});

const batch = (summaries: readonly string[]) =>
  approvalRequestOf({
    pendingApprovalId: "batch0000001",
    batch: batchOfCalls(summaries.map(callOf)),
  });

describe("the size of a Batch", () => {
  it("counts the numbers of the lines", () => {
    const half = "x".repeat(Math.floor(maxSummaryLength / 2) - 1);

    expect(
      batchChunksOf([half, half].map(draftOf)).map((chunk) => chunk.length)
    ).toEqual([1, 1]);
  });
});

describe("the message of a Batch", () => {
  it("shows a call of a local tool with no header between headed groups", () => {
    const connectionCall = (summary: string): ProposedAction => ({
      ...callOf(summary),
      toolName: "call_mcp_tool",
      frozenInput: { connection: "notion" },
    });
    const [block] = approvalBlocksOf(
      [
        approvalRequestOf({
          pendingApprovalId: "batch0000001",
          batch: batchOfCalls([
            connectionCall("Notion: create page A"),
            connectionCall("Notion: create page B"),
            callOf("Keep a note"),
          ]),
        }),
      ],
      telegramTextLimit
    );

    expect(block?.text).toBe(
      "These wait for your Approval:\nNotion\n1. create page A\n2. create page B\n3. Keep a note"
    );
  });

  it("shows numbered lines and Approve all, Reject all, and Details", () => {
    const [block] = approvalBlocksOf(
      [batch(["one", "two"])],
      telegramTextLimit
    );

    expect(block?.text).toBe("These wait for your Approval:\n1. one\n2. two");
    expect(block?.keyboard).toEqual([
      [
        { text: "Approve all", callback_data: "approve:batch0000001" },
        { text: "Reject all", callback_data: "reject:batch0000001" },
        { text: "Details", callback_data: "details:batch0000001" },
      ],
    ]);
  });

  it("fits the text limit with the longest state labels and status", () => {
    const longest = "x".repeat(maxSummaryLength / maxCallsPerBatch - 1);
    const request = {
      ...approvalRequestOf({
        pendingApprovalId: "batch0000001",
        batch: batchOfCalls(
          Array.from({ length: maxCallsPerBatch }, () => callOf(longest))
        ),
      }),
      channelMessageId: "5",
    };
    const labelled = {
      ...request,
      summary: request.summary
        .split("\n")
        .map((line) =>
          line.replace(/^(?<number>\d+\. )/u, "$<number>The service asks: ")
        )
        .join("\n"),
      status: "Approved, but it failed: ".concat("y".repeat(200)),
    };

    const block = editedApprovalBlockOf([labelled], "5", telegramTextLimit);

    expect(block.text.length).toBeLessThanOrEqual(telegramTextLimit);
    expect(block.keyboard).toEqual([]);
  });

  it("fits the text limit with ten calls to two Connections, their headers, and the longest labels", () => {
    const name = "Google Calendar";
    const body = "x".repeat(
      maxSummaryLength / maxCallsPerBatch - name.length - 3
    );
    const calls = Array.from({ length: maxCallsPerBatch }, (_, index) => ({
      ...callOf(`${index < 5 ? name : "Notion"}: ${body}`),
      toolName: "call_mcp_tool",
      frozenInput: { connection: index < 5 ? "cal" : "notion" },
    }));
    const request = {
      ...approvalRequestOf({
        pendingApprovalId: "batch0000001",
        batch: batchOfCalls(calls),
      }),
      channelMessageId: "5",
    };
    const labelled = {
      ...request,
      summary: request.summary
        .split("\n")
        .map((line) =>
          line.replace(/^(?<number>\d+\. )/u, "$<number>The service asks: ")
        )
        .join("\n"),
      status: "Approved, but it failed: ".concat("y".repeat(200)),
    };

    const block = editedApprovalBlockOf([labelled], "5", telegramTextLimit);

    expect(request.summary.split("\n")).toHaveLength(12);
    expect(block.text.length).toBeLessThanOrEqual(telegramTextLimit);
    expect(block.text).toContain(`${name}\n1. `);
  });
});
