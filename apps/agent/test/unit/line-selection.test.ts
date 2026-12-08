import { describe, expect, it } from "vitest";

import {
  everyLineOf,
  isRunnableSelection,
  selectedLineCountOf,
  withLineToggled,
} from "../../src/approval/line-selection.ts";
import { newPendingApprovalId } from "../../src/approval/pending-approval-id.ts";
import { maxCallsPerBatch } from "../../src/approval/proposal.ts";
import {
  approvalPressDataOf,
  lineSelectionPressDataOf,
} from "../../src/channels/telegram/approval-press-data.ts";
import { lineSelectionKeyboardOf } from "../../src/channels/telegram/batch-keyboard.ts";

const telegramCallbackDataLimit = 64;

describe("the line selection of a Batch", () => {
  const pendingApprovalId = newPendingApprovalId();
  const every = everyLineOf(maxCallsPerBatch);

  const dataOf = (lineSelection: number) =>
    lineSelectionKeyboardOf({
      pendingApprovalId,
      lineCount: maxCallsPerBatch,
      lineSelection,
    })
      .flat()
      .flatMap((button) =>
        "callback_data" in button ? [button.callback_data] : []
      );

  it("keeps every button of ten lines within the Telegram limit", () => {
    for (const data of dataOf(every)) {
      expect(new TextEncoder().encode(data).length).toBeLessThanOrEqual(
        telegramCallbackDataLimit
      );
    }
  });

  it("gives each toggle the selection that its tap gives, and Run the shown one", () => {
    const data = dataOf(every);

    expect(
      data.slice(0, maxCallsPerBatch).map(lineSelectionPressDataOf)
    ).toEqual(
      Array.from({ length: maxCallsPerBatch }, (_, lineIndex) => ({
        pendingApprovalId,
        lineSelection: withLineToggled(every, lineIndex),
      }))
    );
    expect(approvalPressDataOf(data[maxCallsPerBatch] ?? "")).toEqual({
      answer: "approve",
      pendingApprovalId,
      lineSelection: every,
    });
    expect(lineSelectionPressDataOf(data.at(-1) ?? "")).toEqual({
      pendingApprovalId,
    });
  });

  it("offers no Run when no line is selected", () => {
    expect(dataOf(0).some((data) => data.startsWith("run"))).toBe(false);
    expect(isRunnableSelection(0, maxCallsPerBatch)).toBe(false);
    expect(isRunnableSelection(every + 1, maxCallsPerBatch)).toBe(false);
    expect(selectedLineCountOf(every, maxCallsPerBatch)).toBe(maxCallsPerBatch);
  });
});
