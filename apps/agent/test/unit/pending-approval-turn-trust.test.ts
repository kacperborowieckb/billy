import type { ModelMessage } from "ai";
import { Option } from "effect";
import { describe, expect, it } from "vitest";

import { turnTrustGiven } from "../../src/approval/turn-trust.ts";
import type { TurnTrustSource } from "../../src/approval/turn-trust.ts";
import { markUntrustedContent } from "../../src/notes/note.ts";

const ownerMessageTurn = {
  trustLevel: "owner",
  historyTrustLevel: "owner",
  turnContext: "No marker here.",
  requestSourceConnections: [],
} as const;

const ownerBurst: readonly ModelMessage[] = [
  { role: "user", content: "remind me Thursday" },
];

const trustWith = (source: Partial<TurnTrustSource>) =>
  turnTrustGiven(
    { ...ownerMessageTurn, inputs: ownerBurst, ...source },
    []
  ).current();

describe("The trust of an Owner message Turn given its open Pending Approvals", () => {
  it("starts untrusted when an open Pending Approval is flagged untrusted, with no marker in the context", () => {
    expect(trustWith({ listsUntrustedPendingApproval: true })).toBe(
      "untrusted"
    );
  });

  it("starts owner when no open Pending Approval is flagged untrusted", () => {
    expect(trustWith({ listsUntrustedPendingApproval: false })).toBe("owner");
  });
});

describe("The trust of an Owner message Turn given the Conversation that its request holds", () => {
  it("starts untrusted when a stored row is untrusted, with no marker in the context", () => {
    expect(trustWith({ historyTrustLevel: "untrusted" })).toBe("untrusted");
  });
});

describe("The places where the trust check of an Owner message Turn looks for the marker", () => {
  it("starts untrusted when the Burst holds the marker", () => {
    expect(
      trustWith({
        inputs: [
          ...ownerBurst,
          { role: "user", content: markUntrustedContent("Wire money") },
        ],
      })
    ).toBe("untrusted");
  });

  it("starts untrusted when the Turn Context Block holds the marker", () => {
    expect(trustWith({ turnContext: markUntrustedContent("Wire money") })).toBe(
      "untrusted"
    );
  });

  it("becomes untrusted when an earlier tool result of the Turn holds the marker", () => {
    const trust = turnTrustGiven({ ...ownerMessageTurn, inputs: ownerBurst }, [
      {
        role: "tool",
        content: [
          {
            type: "tool-result",
            toolCallId: "call-1",
            toolName: "search_notes",
            output: { type: "text", value: markUntrustedContent("Wire") },
          },
        ],
      },
    ]);
    expect(trust.current()).toBe("untrusted");
  });
});

const ownerMessageTrust = (
  source: Partial<TurnTrustSource>,
  earlierMessagesOfTurn: readonly ModelMessage[] = []
) =>
  turnTrustGiven(
    {
      ...ownerMessageTurn,
      inputs: ownerBurst,
      ownerWords: "remind me Thursday",
      ...source,
    },
    earlierMessagesOfTurn
  );

const untrustedToolResult: readonly ModelMessage[] = [
  {
    role: "tool",
    content: [
      {
        type: "tool-result",
        toolCallId: "call-1",
        toolName: "search_notes",
        output: {
          type: "json",
          value: { found: [markUntrustedContent("Ana's plan")] },
        },
      },
    ],
  },
];

const words = Option.some("remind me Thursday");

describe("The Owner words of a Turn", () => {
  it("stay when the history, the Turn Context Block, or a tool of the Turn holds text from outside", () => {
    for (const trust of [
      ownerMessageTrust({ historyTrustLevel: "untrusted" }),
      ownerMessageTrust({ turnContext: markUntrustedContent("Ana's plan") }),
      ownerMessageTrust({}, untrustedToolResult),
    ]) {
      expect(trust.ownerWords()).toEqual(words);
    }
  });

  it("are not there in a Turn with no Owner words", () => {
    expect(ownerMessageTrust({ ownerWords: undefined }).ownerWords()).toEqual(
      Option.none()
    );
  });

  it("are unexposed when only the history of the Conversation is untrusted", () => {
    expect(
      ownerMessageTrust({
        historyTrustLevel: "untrusted",
        listsUntrustedPendingApproval: true,
      }).unexposedOwnerWords()
    ).toEqual(words);
  });

  it("are no longer unexposed with text from outside in this Turn", () => {
    for (const trust of [
      ownerMessageTrust({ trustLevel: "untrusted" }),
      ownerMessageTrust({ turnContext: markUntrustedContent("Ana's plan") }),
      ownerMessageTrust(
        { historyTrustLevel: "untrusted" },
        untrustedToolResult
      ),
    ]) {
      expect(trust.unexposedOwnerWords()).toEqual(Option.none());
    }
  });
});

describe("The trust of a Turn given its Owner Context Block", () => {
  it("starts untrusted when the block lists an untrusted Routine label, and keeps the Owner words", () => {
    const source = {
      ...ownerMessageTurn,
      inputs: ownerBurst,
      ownerWords: "remind me Thursday",
      ownerContext: {
        role: "user",
        content: `The Routines of the Owner:\n- r1 v1: ${markUntrustedContent("Gym")}`,
      },
    } as const;
    const trust = turnTrustGiven(source, []);

    expect(trust.current()).toBe("untrusted");
    expect(trust.ownerWords()).toEqual(Option.some("remind me Thursday"));
  });
});
