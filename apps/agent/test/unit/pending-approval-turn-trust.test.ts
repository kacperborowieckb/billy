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

const ownerWordsWith = (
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
  ).ownerWords();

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

describe("The Owner words of a Turn", () => {
  it("are kept when only the history of the Conversation is untrusted", () => {
    expect(
      ownerWordsWith({
        historyTrustLevel: "untrusted",
        listsUntrustedPendingApproval: true,
      })
    ).toEqual(Option.some("remind me Thursday"));
  });

  it("are dropped for forwarded text, a marker in the Turn Context Block, and a Turn with no Owner Event", () => {
    expect(ownerWordsWith({ trustLevel: "untrusted" })).toEqual(Option.none());
    expect(
      ownerWordsWith({ turnContext: markUntrustedContent("Ana's plan") })
    ).toEqual(Option.none());
    expect(ownerWordsWith({ ownerWords: undefined })).toEqual(Option.none());
  });

  it("are dropped after a tool of the Turn read text from outside", () => {
    expect(
      ownerWordsWith({ historyTrustLevel: "untrusted" }, untrustedToolResult)
    ).toEqual(Option.none());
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
