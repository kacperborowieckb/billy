import { describe, expect, it } from "vitest";

import { approvalRequestOf } from "../../src/approval/approval-request.ts";
import type { ProposalOffer } from "../../src/approval/proposal.ts";
import {
  approvalBlocksOf,
  editedApprovalBlockOf,
} from "../../src/channels/telegram/approval-keyboard.ts";
import { telegramTextLimit } from "../../src/channels/telegram/telegram-send.ts";
import { approvalResultInput } from "../../src/personal-agent/approval-result-turn.ts";

const action = (quick: boolean) => ({
  toolName: "close_open_loop",
  frozenInput: {},
  summary: "Close it",
  quick,
});

const proposalOf = (choices: ProposalOffer["choices"]) =>
  approvalRequestOf({ pendingApprovalId: "offer", proposal: { choices } });

const buttonTextsOf = (choices: ProposalOffer["choices"]) =>
  approvalBlocksOf([proposalOf(choices)], telegramTextLimit)[0]?.keyboard.map(
    (row) => row.map(({ text }) => text)
  );

describe("The buttons of a Proposal", () => {
  it("are only the Choice for one quick action", () => {
    expect(
      buttonTextsOf([{ name: "Drop it", actions: [action(true)] }])
    ).toEqual([["Drop it"]]);
  });

  it("add Reject and Details for one action that is not quick", () => {
    expect(
      buttonTextsOf([{ name: "Drop it", actions: [action(false)] }])
    ).toEqual([["Drop it"], ["Reject", "Details"]]);
  });

  it("add only Details when one of several Choices is not quick", () => {
    expect(
      buttonTextsOf([
        { name: "Move it", actions: [action(false)] },
        { name: "Keep it", actions: [] },
      ])
    ).toEqual([["Move it"], ["Keep it"], ["Details"]]);
  });

  it("stay on their own message, apart from the numbered Approvals", () => {
    const approvals = [
      { pendingApprovalId: "call", summary: "Set the time zone" },
      proposalOf([{ name: "Drop it", actions: [action(true)] }]),
    ];

    const blocks = approvalBlocksOf(approvals, telegramTextLimit);

    expect(blocks.map(({ text }) => text)).toEqual([
      "This waits for your Approval:\nSet the time zone",
      "Drop it:\n- Close it",
    ]);
    const shown = approvals.map((approval, index) => ({
      ...approval,
      channelMessageId: `${index}`,
      ...(index === 1 ? { status: 'Selected "Drop it", done' } : {}),
    }));
    expect(editedApprovalBlockOf(shown, "1", telegramTextLimit)).toMatchObject({
      text: 'Drop it:\n- Close it\nSelected "Drop it", done',
      keyboard: [],
    });
    expect(editedApprovalBlockOf(shown, "0", telegramTextLimit)).toMatchObject({
      text: "This waits for your Approval:\nSet the time zone",
    });
  });
});

describe("The Owner Summary of an action", () => {
  const proposal: ProposalOffer = {
    choices: [
      {
        name: "Drop it",
        actions: [{ ...action(true), ownerSummary: "Text of a service" }],
      },
    ],
  };

  it("is shown to the Owner and never given to the model", () => {
    const input = approvalResultInput({
      pendingApprovalId: "offer",
      kind: "choice_proposal",
      proposal,
      selectedChoice: 0,
      trustLevel: "owner",
    });

    expect(proposalOf(proposal.choices).summary).toContain("Text of a service");
    expect(input.content).toContain("Close it");
    expect(input.content).not.toContain("Text of a service");
  });
});
