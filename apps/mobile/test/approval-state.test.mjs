import assert from "node:assert/strict";
import { test } from "node:test";

import { clientMessageIdOf } from "@repo/contracts/transcript";

import {
  approvalCardHeader,
  buttonKeyOf,
  buttonsOf,
  noPresses,
  noUntickedLines,
  shownStateOf,
  unstoredPresses,
  withLineToggled,
  withPress,
  withPressAnswered,
  withPressStored,
} from "../src/chat/approval-state.ts";
import {
  chatEntriesOf,
  emptyTranscript,
} from "../src/chat/transcript-state.ts";

const at = (minutes) =>
  new Date(Date.UTC(2026, 11, 4, 9, minutes)).toISOString();

const gate = {
  pendingApprovalId: "gate-0000001",
  summary: "Set a Reminder: Call Ana",
  reviewerReason: "It came from a forward",
};

const approvalsItem = (cursor, approvals) => ({
  _tag: "BillyApprovals",
  itemId: `i${cursor}`,
  cursor,
  channel: "app",
  recordedAt: at(cursor),
  approvals,
});

const editedItem = (cursor, editsItemId, approvals) => ({
  _tag: "ApprovalsEdited",
  itemId: `i${cursor}`,
  cursor,
  channel: "app",
  recordedAt: at(cursor),
  editsItemId,
  approvals,
});

const labelsOf = (approval) =>
  buttonsOf(approval).map((button) => [
    button.label,
    button._tag === "Answer" ? button.action : undefined,
  ]);

const pressIdOf = (fill) =>
  clientMessageIdOf(Date.UTC(2026, 11, 4), new Uint8Array(10).fill(fill));

test("a Batch runs the ticked lines, and offers no run with no ticked line", () => {
  const batch = {
    ...gate,
    isBatch: true,
    batchLines: [{ text: "1. a" }, { text: "2. b" }, { text: "3. c" }],
  };
  const runOf = (unticked) => buttonsOf(batch, unticked)[0];
  const untick = (...lines) => {
    let unticked = noUntickedLines;
    for (const line of lines) {
      unticked = withLineToggled(unticked, batch.pendingApprovalId, line);
    }
    return unticked;
  };

  assert.equal(runOf(noUntickedLines).label, "Run 3");
  assert.deepEqual(runOf(noUntickedLines).action, { answer: "approve" });
  assert.equal(runOf(untick(1)).label, "Run 2");
  assert.deepEqual(runOf(untick(1)).action, {
    answer: "approve",
    selection: [0, 2],
  });
  assert.deepEqual(runOf(untick(1, 1)).action, { answer: "approve" });
  assert.equal(runOf(untick(0, 1, 2)).label, "Reject all");
});

test("each kind of Pending Approval gets the buttons that Telegram shows", () => {
  assert.deepEqual(labelsOf(gate), [
    ["Approve", { answer: "approve" }],
    ["Reject", { answer: "reject" }],
    ["Details", undefined],
  ]);
  assert.deepEqual(
    labelsOf({ ...gate, answerLabels: { approve: "Start", reject: "No" } }),
    [
      ["Start", { answer: "approve" }],
      ["Details", undefined],
      ["No", { answer: "reject" }],
    ]
  );
  assert.deepEqual(
    labelsOf({ ...gate, isBatch: true }).map(([label]) => label),
    ["Approve all", "Reject all", "Details"]
  );
  assert.deepEqual(
    labelsOf({
      ...gate,
      serverQuestion: { line: "Which list?", choiceLabels: ["Home", "Work"] },
    }),
    [
      ["Home", { answer: "choose", choice: 0 }],
      ["Work", { answer: "choose", choice: 1 }],
      ["Decline", { answer: "decline" }],
    ]
  );
  assert.deepEqual(
    labelsOf({
      ...gate,
      proposal: {
        choiceLabels: ["Drop it"],
        offersReject: true,
        offersDetails: true,
      },
    }),
    [
      ["Drop it", { answer: "choose", choice: 0 }],
      ["Reject", { answer: "reject" }],
      ["Details", undefined],
    ]
  );
  assert.deepEqual(
    labelsOf({
      ...gate,
      proposal: {
        choiceLabels: ["Drop it", "Keep it"],
        offersReject: false,
        offersDetails: false,
      },
    }).map(([label]) => label),
    ["Drop it", "Keep it"]
  );
});

test("each button of an Approval has its own key, also when two Choices share a label", () => {
  const keys = buttonsOf({
    ...gate,
    proposal: {
      choiceLabels: ["Same", "Same"],
      offersReject: true,
      offersDetails: true,
    },
  }).map(buttonKeyOf);

  assert.equal(new Set(keys).size, keys.length);
});

test("the card header says what the Approvals wait for", () => {
  assert.equal(approvalCardHeader([gate]), "This waits for your Approval:");
  assert.equal(
    approvalCardHeader([
      { ...gate, answerLabels: { approve: "Start", reject: "No" } },
    ]),
    undefined
  );
  assert.equal(
    approvalCardHeader([{ ...gate, isBatch: true }]),
    "These wait for your Approval:"
  );
  assert.equal(
    approvalCardHeader([
      { ...gate, serverQuestion: { line: "Which?", choiceLabels: ["A"] } },
    ]),
    "This waits for your answer:"
  );
});

test("the chat shows an Approval message with its newest edit and hides the edit item", () => {
  const rejected = { ...gate, status: "Rejected" };
  const entries = chatEntriesOf(
    {
      ...emptyTranscript,
      items: [
        approvalsItem(1, [gate]),
        editedItem(2, "i1", [{ ...gate, status: "Approved" }]),
        editedItem(3, "i1", [rejected]),
      ],
    },
    new Date(at(5))
  );

  assert.deepEqual(
    entries.filter(({ kind }) => kind !== "time"),
    [{ kind: "approvals", id: "i1", approvals: [rejected] }]
  );
});

test("a press waits for its answer, resends until stored, and shows a notice", () => {
  const pressId = pressIdOf(1);
  const pressed = withPress(noPresses, {
    pressId,
    itemId: "i1",
    pendingApprovalId: gate.pendingApprovalId,
    action: { answer: "approve" },
  });

  assert.deepEqual(shownStateOf(gate, noPresses), { _tag: "Open" });
  assert.deepEqual(shownStateOf(gate, pressed), { _tag: "Pressed" });
  assert.deepEqual(
    unstoredPresses(pressed).map((press) => press.pressId),
    [pressId]
  );
  assert.deepEqual(unstoredPresses(withPressStored(pressed, pressId)), []);
  assert.deepEqual(
    shownStateOf(gate, withPressAnswered(pressed, pressId, "This expired")),
    { _tag: "Pressed", notice: "This expired" }
  );
  assert.deepEqual(shownStateOf({ ...gate, status: "Expired" }, pressed), {
    _tag: "Answered",
    status: "Expired",
  });
});
