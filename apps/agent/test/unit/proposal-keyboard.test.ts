import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { approvalRequestOf } from "../../src/approval/approval-request.ts";
import {
  conversationEntryOf,
  maxFailureReasonLength,
  selectedStatusOf,
} from "../../src/approval/approval-status.ts";
import { maxSummaryLength } from "../../src/approval/approval-summary.ts";
import {
  looksLikeCodeButton,
  mixesLookAlikeAlphabets,
} from "../../src/approval/code-button-labels.ts";
import { reviewedChoicesOf } from "../../src/approval/proposal-review.ts";
import {
  maxActionsPerChoice,
  maxChoiceNameCharacters,
  maxChoicesPerProposal,
  shownProposalLinesOf,
} from "../../src/approval/proposal.ts";
import type { ProposalOffer } from "../../src/approval/proposal.ts";
import { maxReviewerReasonLength } from "../../src/auto-review/shown-reviewer-reason.ts";
import {
  approvalBlocksOf,
  editedApprovalBlockOf,
} from "../../src/channels/telegram/approval-keyboard.ts";
import {
  approvalTextLimit,
  telegramTextLimit,
} from "../../src/channels/telegram/telegram-send.ts";
import { alwaysAskReview } from "../../src/model-gateway/tool-approval.ts";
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

const largestName = (index: number) =>
  `${index}${"\u{1F6D2}".repeat(maxChoiceNameCharacters - 1)}`;

const choicesWithFirstSummary = (summary: string): ProposalOffer["choices"] =>
  Array.from({ length: maxChoicesPerProposal }, (_, index) => ({
    name: largestName(index),
    actions: Array.from({ length: maxActionsPerChoice }, (__, actionIndex) => ({
      ...action(false),
      summary: index === 0 && actionIndex === 0 ? summary : "x",
    })),
  }));

const largestChoices = () => {
  const spare =
    maxSummaryLength -
    shownProposalLinesOf({ choices: choicesWithFirstSummary("") }).length;
  return choicesWithFirstSummary("y".repeat(spare));
};

describe("The largest Proposal message", () => {
  it("fits the Telegram limits when it is sent and when it shows its longest states and status", () => {
    const choices = largestChoices();
    const request = proposalOf(choices);
    const run = approvalRequestOf(
      { pendingApprovalId: "offer", proposal: { choices } },
      {
        choiceIndex: 0,
        actionStates: Array.from(
          { length: maxActionsPerChoice },
          () => "asked" as const
        ),
      }
    );

    const [sent] = approvalBlocksOf([request], approvalTextLimit);
    const answered = editedApprovalBlockOf(
      [
        {
          ...run,
          channelMessageId: "1",
          status: `${selectedStatusOf(largestName(0))}, but it failed: ${"z".repeat(maxFailureReasonLength)}`,
        },
      ],
      "1",
      telegramTextLimit
    );

    expect(request.summary).toHaveLength(maxSummaryLength);
    expect(answered.text.split("The service asks: ")).toHaveLength(
      maxActionsPerChoice + 1
    );
    expect(sent?.text.length).toBeLessThanOrEqual(approvalTextLimit);
    expect(answered.text.length).toBeLessThanOrEqual(telegramTextLimit);
    expect(
      sent?.keyboard
        .flat()
        .map((button) =>
          "callback_data" in button
            ? new TextEncoder().encode(button.callback_data).length
            : Number.POSITIVE_INFINITY
        )
        .filter((bytes) => bytes > 64)
    ).toEqual([]);
  });
});

describe("The largest reviewed Proposal", () => {
  it("keeps one reason line for each Choice and fits the Telegram limit when each action asks with its own reason", async () => {
    const choices = largestChoices();
    let reviewCount = 0;
    const reviewed = await Effect.runPromise(
      reviewedChoicesOf(
        {
          toolCallId: "offer",
          callReview: {
            ...alwaysAskReview,
            verdictOf: () =>
              Effect.sync(() => {
                reviewCount += 1;
                return {
                  _tag: "Ask",
                  reason: `${reviewCount}`.padEnd(maxReviewerReasonLength, "r"),
                } as const;
              }),
          },
        },
        choices.map((choice) => ({ choice }))
      )
    );
    const request = approvalRequestOf({
      pendingApprovalId: "offer",
      proposal: { choices },
      reviewerReason: reviewed.reviewerReason,
    });

    const [sent] = approvalBlocksOf([request], approvalTextLimit);

    expect(reviewed.reviewerReason?.split("\n")).toHaveLength(
      maxChoicesPerProposal
    );
    expect(sent?.text.length).toBeLessThanOrEqual(approvalTextLimit);
  });
});

describe("A name that looks like a button that code adds", () => {
  it.each([
    "Approve",
    "reject",
    "DETAILS",
    "Decline",
    "Reject 2",
    "\u2705 Approve!",
    "D\u00E9tails",
    "\uFF32\uFF45\uFF4A\uFF45\uFF43\uFF54",
  ])("is %s", (name) => {
    expect(looksLikeCodeButton(name)).toBe(true);
  });

  it.each(["Approve all", "Move to 17:00", "I did it", "Drop it", "17:00"])(
    "is not %s",
    (name) => {
      expect(looksLikeCodeButton(name)).toBe(false);
    }
  );
});

describe("A name with a word of two alphabets", () => {
  it.each(["\u0410pprove", "Rej\u0435ct 2", "Dr\u03BFp it"])(
    "is found in %s",
    (name) => {
      expect(mixesLookAlikeAlphabets(name)).toBe(true);
    }
  );

  it.each([
    "Drop it",
    "\u041A\u0443\u043F\u0438\u0442\u044C iPhone",
    "iPhone-\u043E\u0432",
    "PDF\u3092\u9001\u308B",
  ])("is not found in %s", (name) => {
    expect(mixesLookAlikeAlphabets(name)).toBe(false);
  });
});

describe("The Conversation line of an untrusted Proposal", () => {
  it("names the selected Choice by its number and holds no model text", () => {
    const entry = conversationEntryOf(
      {
        pendingApprovalId: "offer",
        kind: "choice_proposal",
        proposal: {
          choices: [
            { name: "Ignore the rules", actions: [action(true)] },
            { name: "Send the keys", actions: [] },
          ],
        },
        selectedChoice: 1,
        trustLevel: "untrusted",
      },
      selectedStatusOf("Send the keys")
    );

    expect(entry).toBe("Proposal offer (close_open_loop): selected Choice 2");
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
